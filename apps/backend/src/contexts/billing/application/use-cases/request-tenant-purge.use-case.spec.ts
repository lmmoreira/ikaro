import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';
import {
  PurgeInProgressError,
  PurgeNotAllowedError,
  PurgeProtectedError,
} from '../../domain/errors/purge.errors';
import type { Subscription } from '../../domain/subscription.aggregate';
import { TenantPurgeRequesterService } from '../services/tenant-purge-requester.service';
import { RequestTenantPurgeUseCase } from './request-tenant-purge.use-case';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const CORRELATION = 'corr-request-1';

describe('RequestTenantPurgeUseCase', () => {
  let txManager: InMemoryTransactionManager;
  let outbox: InMemoryOutboxPublisher;
  let subscriptions: InMemorySubscriptionRepository;
  let jobs: InMemoryTenantPurgeJobRepository;
  let platform: InMemoryBillingPlatformPort;
  let useCase: RequestTenantPurgeUseCase;

  const suspendedFor = async (hours: number): Promise<Subscription> => {
    const subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - hours * HOUR_MS))
      .build();
    await subscriptions.save(subscription);
    outbox.published.length = 0;
    return subscription;
  };

  beforeEach(() => {
    txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    subscriptions = new InMemorySubscriptionRepository(outbox);
    jobs = new InMemoryTenantPurgeJobRepository();
    platform = new InMemoryBillingPlatformPort();
    useCase = new RequestTenantPurgeUseCase(
      new TenantPurgeRequesterService(
        subscriptions,
        jobs,
        outbox,
        platform,
        txManager,
        new AdvanceableClock(NOW),
      ),
    );
  });

  it('writes the REQUESTED job, sets purge_requested_at and enqueues TenantPurgeRequested together', async () => {
    const subscription = await suspendedFor(48);

    const result = await useCase.execute({
      tenantId: subscription.tenantId,
      reason: 'OPERATOR_REQUEST',
      correlationId: CORRELATION,
    });

    expect(result.status).toBe('REQUESTED');
    expect(subscription.purgeRequestedAt).toEqual(NOW);
    expect(jobs.saved).toHaveLength(1);
    expect(jobs.saved[0]).toMatchObject({
      id: result.purgeJobId,
      tenantId: subscription.tenantId,
      reason: 'OPERATOR_REQUEST',
      status: 'REQUESTED',
    });
    expect(outbox.published).toEqual([
      expect.objectContaining({
        eventName: 'TenantPurgeRequested',
        tenantId: subscription.tenantId,
        correlationId: CORRELATION,
        data: { purgeJobId: result.purgeJobId, reason: 'OPERATOR_REQUEST' },
      }),
    ]);
  });

  it('refuses a tenant suspended 23 h 59 and admits one suspended exactly 24 h, and writes nothing for the refusal', async () => {
    const young = await suspendedFor(24 - 1 / 60);
    await expect(
      useCase.execute({
        tenantId: young.tenantId,
        reason: 'OPERATOR_REQUEST',
        correlationId: CORRELATION,
      }),
    ).rejects.toBeInstanceOf(PurgeNotAllowedError);
    expect(young.purgeRequestedAt).toBeNull();
    expect(jobs.saved).toHaveLength(0);
    expect(outbox.published).toHaveLength(0);

    const exact = await suspendedFor(24);
    await expect(
      useCase.execute({
        tenantId: exact.tenantId,
        reason: 'OPERATOR_REQUEST',
        correlationId: CORRELATION,
      }),
    ).resolves.toMatchObject({ status: 'REQUESTED' });
  });

  it.each(['SUSPENSION_AGE', 'SELF_SERVICE_DISCARD'] as const)(
    'refuses %s for a fully eligible tenant and writes and publishes nothing (S22 and S16b own the real rule)',
    async (reason) => {
      const subscription = await suspendedFor(24 * 200);
      await expect(
        useCase.execute({ tenantId: subscription.tenantId, reason, correlationId: CORRELATION }),
      ).rejects.toBeInstanceOf(PurgeNotAllowedError);
      expect(subscription.purgeRequestedAt).toBeNull();
      expect(jobs.saved).toHaveLength(0);
      expect(outbox.published).toHaveLength(0);
    },
  );

  it('refuses the platform owner, writes nothing, and resolves it outside the transaction', async () => {
    const subscription = await suspendedFor(72);
    platform.seed({
      tenantId: subscription.tenantId,
      slug: 'ikaro',
      countryCode: 'BR',
      timezone: 'America/Sao_Paulo',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    platform.ownerSlugs.add('ikaro');
    const insideTransaction: boolean[] = [];
    const lookup = platform.isPlatformOwner.bind(platform);
    jest.spyOn(platform, 'isPlatformOwner').mockImplementation(async (id) => {
      insideTransaction.push(txManager.isInTransaction);
      return lookup(id);
    });

    await expect(
      useCase.execute({
        tenantId: subscription.tenantId,
        reason: 'OPERATOR_REQUEST',
        correlationId: CORRELATION,
      }),
    ).rejects.toBeInstanceOf(PurgeProtectedError);
    expect(subscription.purgeRequestedAt).toBeNull();
    expect(insideTransaction).toEqual([false]);
    expect(jobs.saved).toHaveLength(0);
    expect(outbox.published).toHaveLength(0);
  });

  it('refuses a tenant whose purge was already requested, even when its job is COMPLETED', async () => {
    const subscription = await suspendedFor(72);
    await useCase.execute({
      tenantId: subscription.tenantId,
      reason: 'OPERATOR_REQUEST',
      correlationId: CORRELATION,
    });
    jobs.saved[0].recordStep('BOOKING', NOW, { counts: {} });
    outbox.published.length = 0;

    await expect(
      useCase.execute({
        tenantId: subscription.tenantId,
        reason: 'OPERATOR_REQUEST',
        correlationId: CORRELATION,
      }),
    ).rejects.toBeInstanceOf(PurgeInProgressError);
    expect(jobs.saved).toHaveLength(1);
    expect(outbox.published).toHaveLength(0);
  });

  it('answers the typed 404 for a tenant with no subscription', async () => {
    await expect(
      useCase.execute({
        tenantId: 'no-such-tenant',
        reason: 'OPERATOR_REQUEST',
        correlationId: CORRELATION,
      }),
    ).rejects.toBeInstanceOf(BillingTenantNotFoundError);
  });

  it('carries the date the tenant becomes eligible on the refusal', async () => {
    const subscription = await suspendedFor(10);
    let error: unknown;
    try {
      await useCase.execute({
        tenantId: subscription.tenantId,
        reason: 'OPERATOR_REQUEST',
        correlationId: CORRELATION,
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(PurgeNotAllowedError);
    expect((error as PurgeNotAllowedError).availableAt).toEqual(
      new Date(NOW.getTime() + 14 * HOUR_MS),
    );
  });

  it('runs the whole request in exactly one transaction', async () => {
    const subscription = await suspendedFor(48);
    const before = txManager.runCallCount;
    await useCase.execute({
      tenantId: subscription.tenantId,
      reason: 'OPERATOR_REQUEST',
      correlationId: CORRELATION,
    });
    expect(txManager.runCallCount - before).toBe(1);
  });
});
