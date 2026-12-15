import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import {
  BillingAccountBuilder,
  SubscriptionBuilder,
  TenantPurgeJobBuilder,
} from '../../../../test/builders/billing';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import { InMemoryOperatorAuditRepository } from '../../../../test/repositories/billing/in-memory-operator-audit.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import {
  BillingTenantNotFoundError,
  UnsuspendNotAllowedError,
} from '../../domain/errors/billing-domain.error';
import { PurgeInProgressError } from '../../domain/errors/purge.errors';
import { UnsuspendTenantUseCase } from './unsuspend-tenant.use-case';

const NOW = new Date('2026-11-12T12:00:00.000Z');
const SUSPENDED_AT = new Date('2026-11-01T08:00:00.000Z');
const INPUT = { operator: 'Ana Souza', reason: 'false positive', correlationId: 'corr-req-2' };

describe('UnsuspendTenantUseCase', () => {
  let outbox: InMemoryOutboxPublisher;
  let subscriptions: InMemorySubscriptionRepository;
  let audits: InMemoryOperatorAuditRepository;
  let accounts: InMemoryBillingAccountRepository;
  let purgeJobs: InMemoryTenantPurgeJobRepository;
  let useCase: UnsuspendTenantUseCase;

  beforeEach(() => {
    const txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    subscriptions = new InMemorySubscriptionRepository(outbox);
    audits = new InMemoryOperatorAuditRepository();
    accounts = new InMemoryBillingAccountRepository();
    purgeJobs = new InMemoryTenantPurgeJobRepository();
    useCase = new UnsuspendTenantUseCase(
      subscriptions,
      accounts,
      audits,
      txManager,
      new AdvanceableClock(NOW),
      purgeJobs,
    );
  });

  it('lifts an OPERATOR suspension, audits it and publishes SubscriptionReactivated with the span start', async () => {
    const subscription = new SubscriptionBuilder().withSuspension('OPERATOR', SUSPENDED_AT).build();
    await subscriptions.save(subscription);

    const result = await useCase.execute({ tenantId: subscription.tenantId, ...INPUT });

    expect(result.status).not.toBe('SUSPENDED');
    expect(result.suspensionReason).toBeNull();
    expect(audits.saved).toHaveLength(1);
    expect(audits.saved[0]).toMatchObject({ action: 'UNSUSPEND', actor: 'Ana Souza' });
    expect(outbox.published).toHaveLength(1);
    expect(outbox.published[0]).toMatchObject({
      eventName: 'SubscriptionReactivated',
      correlationId: 'corr-req-2',
      data: { reactivatedAt: NOW.toISOString(), suspendedAt: SUSPENDED_AT.toISOString() },
    });
  });

  it('puts the billing email on SubscriptionReactivated, and null when the tenant has no account', async () => {
    const withEmail = new SubscriptionBuilder().withSuspension('OPERATOR', SUSPENDED_AT).build();
    const withoutAccount = new SubscriptionBuilder()
      .withSuspension('OPERATOR', SUSPENDED_AT)
      .build();
    await subscriptions.save(withEmail);
    await subscriptions.save(withoutAccount);
    await accounts.save(
      new BillingAccountBuilder()
        .withTenantId(withEmail.tenantId)
        .withBillingEmail('billing@example.test')
        .build(),
    );

    await useCase.execute({ tenantId: withEmail.tenantId, ...INPUT });
    await useCase.execute({ tenantId: withoutAccount.tenantId, ...INPUT });

    expect(outbox.published.map((event) => event.data)).toEqual([
      expect.objectContaining({ recipientEmail: 'billing@example.test', exempt: false }),
      expect.objectContaining({ recipientEmail: null, exempt: false }),
    ]);
  });

  it('refuses to reactivate a payment-based suspension, with no audit row and no event', async () => {
    const subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', SUSPENDED_AT)
      .build();
    await subscriptions.save(subscription);

    await expect(useCase.execute({ tenantId: subscription.tenantId, ...INPUT })).rejects.toThrow(
      UnsuspendNotAllowedError,
    );

    expect(audits.saved).toHaveLength(0);
    expect(outbox.published).toHaveLength(0);
  });

  it('is a no-op (200, no audit row, no event) for a tenant that is not suspended', async () => {
    const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(subscription);
    outbox.published.length = 0;

    const result = await useCase.execute({ tenantId: subscription.tenantId, ...INPUT });

    expect(result.status).toBe('ACTIVE');
    expect(audits.saved).toHaveLength(0);
    expect(outbox.published).toHaveLength(0);
  });

  it("never touches another tenant's subscription: a request for tenant B leaves tenant A suspended", async () => {
    const tenantA = new SubscriptionBuilder().withSuspension('OPERATOR', SUSPENDED_AT).build();
    await subscriptions.save(tenantA);
    outbox.published.length = 0;

    await expect(
      useCase.execute({ tenantId: '0197b0a0-0000-7000-8000-0000000000b2', ...INPUT }),
    ).rejects.toThrow(BillingTenantNotFoundError);

    expect(subscriptions.saved[0]?.status).toBe('SUSPENDED');
    expect(audits.saved).toHaveLength(0);
    expect(outbox.published).toHaveLength(0);
  });

  describe('a tenant with a purge requested (M27-S03, UC-134 A1)', () => {
    const purged = () =>
      new SubscriptionBuilder()
        .withSuspension('OPERATOR', SUSPENDED_AT)
        .withPurgeRequestedAt(new Date(NOW.getTime() - 60_000))
        .build();

    it.each(['REQUESTED', 'IN_PROGRESS', 'FAILED'] as const)(
      'refuses with PURGE_IN_PROGRESS while the job is %s, and changes nothing',
      async (status) => {
        const subscription = purged();
        await subscriptions.save(subscription);
        purgeJobs.saved.push(
          new TenantPurgeJobBuilder()
            .withTenantId(subscription.tenantId)
            .withStatus(status)
            .build(),
        );

        await expect(
          useCase.execute({ tenantId: subscription.tenantId, ...INPUT }),
        ).rejects.toBeInstanceOf(PurgeInProgressError);

        expect(audits.saved).toHaveLength(0);
        expect(outbox.published).toHaveLength(0);
        expect((await subscriptions.findByTenantId(subscription.tenantId))?.status).toBe(
          'SUSPENDED',
        );
      },
    );

    it('refuses with REACTIVATE_NOT_ALLOWED once the purge is COMPLETED', async () => {
      const subscription = purged();
      await subscriptions.save(subscription);
      purgeJobs.saved.push(
        new TenantPurgeJobBuilder()
          .withTenantId(subscription.tenantId)
          .withStatus('COMPLETED')
          .build(),
      );

      await expect(
        useCase.execute({ tenantId: subscription.tenantId, ...INPUT }),
      ).rejects.toMatchObject({ reason: 'PURGED' });
      expect(audits.saved).toHaveLength(0);
    });

    it('never reads the job for an unmarked subscription', async () => {
      const subscription = new SubscriptionBuilder()
        .withSuspension('OPERATOR', SUSPENDED_AT)
        .build();
      await subscriptions.save(subscription);
      const spy = jest.spyOn(purgeJobs, 'findLatestByTenant');

      await useCase.execute({ tenantId: subscription.tenantId, ...INPUT });

      expect(spy).not.toHaveBeenCalled();
    });
  });
});
