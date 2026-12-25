import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemoryOperatorAuditRepository } from '../../../../test/repositories/billing/in-memory-operator-audit.repository';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';
import {
  PurgeInProgressError,
  PurgeNotAllowedError,
  PurgeProtectedError,
  SlugConfirmationMismatchError,
} from '../../domain/errors/purge.errors';
import type { Subscription } from '../../domain/subscription.aggregate';
import { TenantPurgeRequesterService } from '../services/tenant-purge-requester.service';
import { OperatorDeleteTenantUseCase } from './operator-delete-tenant.use-case';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const CORRELATION = 'corr-request-1';
const SLUG = 'autospa-premium';
const OPERATOR = '0192f5a0-0000-7000-8000-0000000000a1';

describe('OperatorDeleteTenantUseCase', () => {
  let txManager: InMemoryTransactionManager;
  let outbox: InMemoryOutboxPublisher;
  let subscriptions: InMemorySubscriptionRepository;
  let jobs: InMemoryTenantPurgeJobRepository;
  let audits: InMemoryOperatorAuditRepository;
  let platform: InMemoryBillingPlatformPort;
  let useCase: OperatorDeleteTenantUseCase;

  const seedTenant = (subscription: Subscription, slug = SLUG): Subscription => {
    platform.seed({
      tenantId: subscription.tenantId,
      slug,
      countryCode: 'BR',
      timezone: 'America/Sao_Paulo',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    return subscription;
  };
  const suspendedFor = async (hours: number): Promise<Subscription> => {
    const subscription = seedTenant(
      new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - hours * HOUR_MS))
        .build(),
    );
    await subscriptions.save(subscription);
    outbox.published.length = 0;
    return subscription;
  };
  const del = (tenantId: string, confirmSlug = SLUG) =>
    useCase.execute({ tenantId, operator: OPERATOR, confirmSlug, correlationId: CORRELATION });
  const expectNothingWritten = () => {
    expect(jobs.saved).toHaveLength(0);
    expect(audits.saved).toHaveLength(0);
    expect(outbox.published).toHaveLength(0);
  };

  beforeEach(() => {
    txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    subscriptions = new InMemorySubscriptionRepository(outbox);
    jobs = new InMemoryTenantPurgeJobRepository();
    audits = new InMemoryOperatorAuditRepository();
    platform = new InMemoryBillingPlatformPort();
    useCase = new OperatorDeleteTenantUseCase(
      platform,
      new TenantPurgeRequesterService(
        subscriptions,
        jobs,
        outbox,
        audits,
        platform,
        txManager,
        new AdvanceableClock(NOW),
      ),
    );
  });

  it('writes the REQUESTED job, purge_requested_at, TenantPurgeRequested and one DELETE_TENANT audit row together', async () => {
    const subscription = await suspendedFor(48);

    const result = await del(subscription.tenantId);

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
    expect(audits.saved).toHaveLength(1);
    expect(audits.saved[0]).toMatchObject({
      tenantId: subscription.tenantId,
      actor: OPERATOR,
      action: 'DELETE_TENANT',
      reason: 'OPERATOR_REQUEST',
    });
    expect(audits.saved[0].payload()).toEqual({ reason: 'OPERATOR_REQUEST' });
  });

  it('never records text the caller sent beyond the input: the audit row and the event carry only the fixed code', async () => {
    const subscription = await suspendedFor(48);
    const typed = 'contact Maria Silva, maria@example.com';

    await useCase.execute({
      tenantId: subscription.tenantId,
      operator: OPERATOR,
      confirmSlug: SLUG,
      correlationId: CORRELATION,
      reason: typed,
    } as Parameters<typeof useCase.execute>[0]);

    expect(JSON.stringify(audits.saved)).not.toContain('Maria');
    expect(JSON.stringify(outbox.published)).not.toContain('Maria');
    expect(audits.saved[0].payload()).toEqual({ reason: 'OPERATOR_REQUEST' });
  });

  it('refuses a mistyped slug before any transaction, and writes nothing', async () => {
    const subscription = await suspendedFor(48);

    await expect(del(subscription.tenantId, 'other-slug')).rejects.toBeInstanceOf(
      SlugConfirmationMismatchError,
    );

    expect(txManager.runCallCount).toBe(0);
    expect(subscription.purgeRequestedAt).toBeNull();
    expectNothingWritten();
  });

  it('answers the typed 404 for a tenant Platform does not know', async () => {
    await expect(del('no-such-tenant')).rejects.toBeInstanceOf(BillingTenantNotFoundError);
    expectNothingWritten();
  });

  it('answers the typed 404 for a Platform tenant with no subscription, and creates nothing', async () => {
    const orphan = seedTenant(new SubscriptionBuilder().build());

    await expect(del(orphan.tenantId)).rejects.toBeInstanceOf(BillingTenantNotFoundError);

    expectNothingWritten();
  });

  it('refuses a tenant suspended 23 h 59 and admits one suspended exactly 24 h, and writes nothing for the refusal', async () => {
    const young = await suspendedFor(24 - 1 / 60);
    const refusal = await del(young.tenantId).catch((caught: unknown) => caught);
    expect(refusal).toBeInstanceOf(PurgeNotAllowedError);
    // suspended one minute short of 24 h: it becomes eligible one minute from now
    expect((refusal as PurgeNotAllowedError).availableAt).toEqual(new Date(NOW.getTime() + 60_000));
    expect(young.purgeRequestedAt).toBeNull();
    expectNothingWritten();

    const exact = await suspendedFor(24);
    await expect(del(exact.tenantId)).resolves.toMatchObject({ status: 'REQUESTED' });
    expect(audits.saved).toHaveLength(1);
  });

  it('refuses an active tenant and an exempt tenant, and writes nothing', async () => {
    const active = seedTenant(new SubscriptionBuilder().build());
    await subscriptions.save(active);
    const exempt = seedTenant(new SubscriptionBuilder().withExempt(true).build());
    await subscriptions.save(exempt);
    outbox.published.length = 0;

    await expect(del(active.tenantId)).rejects.toBeInstanceOf(PurgeNotAllowedError);
    await expect(del(exempt.tenantId)).rejects.toBeInstanceOf(PurgeNotAllowedError);

    expectNothingWritten();
  });

  it('refuses the platform owner before any other rule, resolves it outside the transaction, and writes nothing', async () => {
    const subscription = await suspendedFor(72);
    platform.ownerSlugs.add(SLUG);
    const insideTransaction: boolean[] = [];
    const lookup = platform.isPlatformOwner.bind(platform);
    jest.spyOn(platform, 'isPlatformOwner').mockImplementation(async (id) => {
      insideTransaction.push(txManager.isInTransaction);
      return lookup(id);
    });

    await expect(del(subscription.tenantId)).rejects.toBeInstanceOf(PurgeProtectedError);

    expect(subscription.purgeRequestedAt).toBeNull();
    expect(insideTransaction).toEqual([false]);
    expectNothingWritten();
  });

  it('refuses a tenant whose purge was already requested, even when its job is COMPLETED, and records one audit row only', async () => {
    const subscription = await suspendedFor(72);
    await del(subscription.tenantId);
    jobs.saved[0].recordStep('BOOKING', NOW, { counts: {} });
    outbox.published.length = 0;

    await expect(del(subscription.tenantId)).rejects.toBeInstanceOf(PurgeInProgressError);

    expect(jobs.saved).toHaveLength(1);
    expect(audits.saved).toHaveLength(1);
    expect(outbox.published).toHaveLength(0);
  });

  it('carries the date the tenant becomes eligible on the refusal', async () => {
    const subscription = await suspendedFor(10);

    const error = await del(subscription.tenantId).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PurgeNotAllowedError);
    expect((error as PurgeNotAllowedError).availableAt).toEqual(
      new Date(NOW.getTime() + 14 * HOUR_MS),
    );
  });

  it('runs the whole request in exactly one transaction', async () => {
    const subscription = await suspendedFor(48);
    const before = txManager.runCallCount;

    await del(subscription.tenantId);

    expect(txManager.runCallCount - before).toBe(1);
  });
});
