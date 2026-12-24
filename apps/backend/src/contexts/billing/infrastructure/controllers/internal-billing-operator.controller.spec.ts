import { TenantPurgeJobBuilder } from '../../../../test/builders/billing';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTenantPurgeWorkRepository } from '../../../../test/infrastructure/in-memory-tenant-purge-work.repository';
import { RetryTenantPurgeUseCase } from '../../application/use-cases/retry-tenant-purge.use-case';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import { PlatformAdminGuard } from '../../../../shared/guards/platform-admin.guard';
import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryOperatorAuditRepository } from '../../../../test/repositories/billing/in-memory-operator-audit.repository';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { ExtendGraceUseCase } from '../../application/use-cases/extend-grace.use-case';
import { ListTenantBillingStatusUseCase } from '../../application/use-cases/list-tenant-billing-status.use-case';
import type { ProviderChargeCancellationService } from '../../application/services/provider-charge-cancellation.service';
import { SetTenantExemptUseCase } from '../../application/use-cases/set-tenant-exempt.use-case';
import { SuspendTenantByOperatorUseCase } from '../../application/use-cases/suspend-tenant-by-operator.use-case';
import { UnsuspendTenantUseCase } from '../../application/use-cases/unsuspend-tenant.use-case';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import { InternalBillingOperatorController } from './internal-billing-operator.controller';

const NOW = new Date('2026-11-12T12:00:00.000Z');
const CORRELATION_ID = '0197b0a0-0000-7000-8000-0000000000c1';
const BODY = { operator: 'Ana Souza', reason: 'abuse report' };

describe('InternalBillingOperatorController', () => {
  let subscriptions: InMemorySubscriptionRepository;
  let controller: InternalBillingOperatorController;
  let purgeJobs: InMemoryTenantPurgeJobRepository;
  let audits: InMemoryOperatorAuditRepository;
  let outbox: InMemoryOutboxPublisher;

  beforeEach(() => {
    subscriptions = new InMemorySubscriptionRepository();
    audits = new InMemoryOperatorAuditRepository();
    const tx = new InMemoryTransactionManager();
    const clock = new AdvanceableClock(NOW);
    purgeJobs = new InMemoryTenantPurgeJobRepository(clock);
    outbox = new InMemoryOutboxPublisher(tx);
    controller = new InternalBillingOperatorController(
      new SuspendTenantByOperatorUseCase(
        subscriptions,
        new InMemoryBillingAccountRepository(),
        audits,
        tx,
        clock,
      ),
      new UnsuspendTenantUseCase(
        subscriptions,
        new InMemoryBillingAccountRepository(),
        audits,
        tx,
        clock,
        new InMemoryTenantPurgeJobRepository(),
      ),
      new ExtendGraceUseCase(subscriptions, audits, tx, clock),
      new SetTenantExemptUseCase(
        subscriptions,
        audits,
        tx,
        clock,
        new InMemoryBillingPlatformPort(),
        {
          appEnv: 'local',
          platformOwnerSlug: null,
        },
        new InMemoryChargeRepository(),
        // These routes never reach the provider step (no charge exists in this spec), and the real
        // service needs a registry and four repositories, so a one-method double stands in; the
        // exempt hook's provider call is asserted in set-tenant-exempt.use-case.spec.ts.
        { execute: jest.fn() } as unknown as ProviderChargeCancellationService,
        new InMemoryTenantPurgeJobRepository(),
      ),
      new ListTenantBillingStatusUseCase(subscriptions, new InMemoryChargeRepository(), clock),
      new RetryTenantPurgeUseCase(
        purgeJobs,
        new InMemoryTenantPurgeWorkRepository(),
        audits,
        outbox,
        tx,
        clock,
      ),
    );
  });

  it('carries InternalApiGuard and PlatformAdminGuard on every route', () => {
    const guards = Reflect.getMetadata(
      '__guards__',
      InternalBillingOperatorController,
    ) as unknown[];

    expect(guards).toEqual([InternalApiGuard, PlatformAdminGuard]);
  });

  it('suspend answers the state after the action', async () => {
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(subscription);

    await expect(
      controller.suspend(subscription.tenantId, BODY, CORRELATION_ID),
    ).resolves.toMatchObject({
      status: 'SUSPENDED',
      suspensionReason: 'OPERATOR',
    });
  });

  it('suspend of an exempt tenant is a 403 through the error mapper', async () => {
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true).build();
    await subscriptions.save(subscription);

    await expect(
      controller.suspend(subscription.tenantId, BODY, CORRELATION_ID),
    ).rejects.toMatchObject({
      status: 403,
    });
  });

  it('unsuspend of a payment-based suspension is a 409 through the error mapper', async () => {
    const subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date('2026-11-01T00:00:00.000Z'))
      .build();
    await subscriptions.save(subscription);

    await expect(
      controller.unsuspend(subscription.tenantId, BODY, CORRELATION_ID),
    ).rejects.toMatchObject({
      status: 409,
    });
  });

  it('grace on a tenant that is not PAST_DUE is a 409 through the error mapper', async () => {
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(subscription);

    await expect(
      controller.grace(subscription.tenantId, { ...BODY, graceUntil: '2026-12-01T00:00:00.000Z' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('exempt sets free access', async () => {
    const subscription = new SubscriptionBuilder().withStatus('TRIALING').build();
    await subscriptions.save(subscription);

    await expect(
      controller.exempt(subscription.tenantId, { ...BODY, exempt: true }, CORRELATION_ID),
    ).resolves.toMatchObject({ status: 'ACTIVE', exempt: true });
  });

  it('an unknown tenant is a 404 through the error mapper', async () => {
    await expect(
      controller.suspend('0197b0a0-0000-7000-8000-000000000001', BODY, CORRELATION_ID),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('list returns the paginated page', async () => {
    await subscriptions.save(new SubscriptionBuilder().withStatus('ACTIVE').build());

    const page = await controller.list({ limit: 25, offset: 0 });

    expect(page.pagination.total).toBe(1);
  });
  it('retryTenantPurge audits the operator and never persists, emits or logs the reason text', async () => {
    const job = new TenantPurgeJobBuilder().withStatus('FAILED').build();
    purgeJobs.saved.push(job);
    const body = { operator: 'Ana Souza', reason: 'contact maria@example.com about it' };

    await expect(controller.retryTenantPurge(job.tenantId, body, CORRELATION_ID)).resolves.toEqual({
      purgeJobId: job.id,
      phase: 'REQUESTED',
    });

    expect(audits.saved[0]).toMatchObject({ action: 'RETRY_PURGE', actor: 'Ana Souza' });
    expect(JSON.stringify([audits.saved, outbox.published])).not.toContain('maria@example.com');
    expect(
      Reflect.getMetadata(
        '__httpCode__',
        InternalBillingOperatorController.prototype.retryTenantPurge,
      ),
    ).toBe(202);
  });
});
