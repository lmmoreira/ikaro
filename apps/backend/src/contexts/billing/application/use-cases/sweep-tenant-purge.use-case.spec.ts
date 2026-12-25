import { BillingAccountBuilder, SubscriptionBuilder } from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryOperatorAuditRepository } from '../../../../test/repositories/billing/in-memory-operator-audit.repository';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import type { Subscription } from '../../domain/subscription.aggregate';
import { TenantPurgeRequesterService } from '../services/tenant-purge-requester.service';
import { SweepTenantPurgeUseCase } from './sweep-tenant-purge.use-case';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const CORRELATION = 'corr-sweep-1';

describe('SweepTenantPurgeUseCase', () => {
  let txManager: InMemoryTransactionManager;
  let outbox: InMemoryOutboxPublisher;
  let subscriptions: InMemorySubscriptionRepository;
  let accounts: InMemoryBillingAccountRepository;
  let jobs: InMemoryTenantPurgeJobRepository;
  let audits: InMemoryOperatorAuditRepository;
  let clock: AdvanceableClock;
  let useCase: SweepTenantPurgeUseCase;

  const seed = async (subscription: Subscription): Promise<Subscription> => {
    await subscriptions.save(subscription);
    outbox.published.length = 0;
    return subscription;
  };
  const suspendedDaysAgo = (days: number) =>
    new SubscriptionBuilder().withSuspension(
      'NON_PAYMENT',
      new Date(NOW.getTime() - days * DAY_MS),
    );
  const run = (subscription: Subscription) =>
    useCase.execute({ tenantId: subscription.tenantId, correlationId: CORRELATION });

  beforeEach(() => {
    txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    subscriptions = new InMemorySubscriptionRepository(outbox);
    accounts = new InMemoryBillingAccountRepository();
    jobs = new InMemoryTenantPurgeJobRepository();
    audits = new InMemoryOperatorAuditRepository();
    clock = new AdvanceableClock(NOW);
    const request = new TenantPurgeRequesterService(
      subscriptions,
      jobs,
      outbox,
      audits,
      new InMemoryBillingPlatformPort(),
      txManager,
      clock,
    );
    useCase = new SweepTenantPurgeUseCase(subscriptions, accounts, txManager, clock, request);
  });

  describe('the warning (step 1)', () => {
    it('marks_a_tenant_exactly_seven_days_before_its_deadline_and_enqueues_the_warning_with_the_billing_email', async () => {
      const subscription = await seed(suspendedDaysAgo(83).build());
      accounts.saved.push(
        new BillingAccountBuilder()
          .withTenantId(subscription.tenantId)
          .withBillingEmail('billing@example.test')
          .build(),
      );

      const result = await run(subscription);

      expect(result.outcome).toBe('WARNED');
      expect(subscription.purgeWarning7SentAt).toEqual(NOW);
      expect(outbox.published).toEqual([
        expect.objectContaining({
          eventName: 'TenantPurgeWarning',
          tenantId: subscription.tenantId,
          correlationId: CORRELATION,
          data: expect.objectContaining({
            daysBefore: 7,
            recipientEmail: 'billing@example.test',
            purgeAt: new Date(NOW.getTime() + 7 * DAY_MS).toISOString(),
          }),
        }),
      ]);
      expect(jobs.saved).toHaveLength(0);
    });

    it('does_nothing_one_second_before_the_warning_boundary', async () => {
      const subscription = await seed(
        new SubscriptionBuilder()
          .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 83 * DAY_MS + 1000))
          .build(),
      );

      expect((await run(subscription)).outcome).toBe('UNCHANGED');
      expect(subscription.purgeWarning7SentAt).toBeNull();
      expect(outbox.published).toHaveLength(0);
    });

    it('a_second_run_the_same_day_sends_nothing_and_does_not_purge', async () => {
      const subscription = await seed(suspendedDaysAgo(83).build());

      await run(subscription);
      outbox.published.length = 0;
      const second = await run(subscription);

      expect(second.outcome).toBe('UNCHANGED');
      expect(outbox.published).toHaveLength(0);
      expect(jobs.saved).toHaveLength(0);
    });

    it('a_tenant_already_past_its_deadline_is_warned_that_day_and_not_purged', async () => {
      const subscription = await seed(suspendedDaysAgo(400).build());

      const result = await run(subscription);

      expect(result.outcome).toBe('WARNED');
      expect(subscription.purgeRequestedAt).toBeNull();
      expect(jobs.saved).toHaveLength(0);
    });

    it('falls_back_to_a_null_recipient_when_there_is_no_billing_email_so_the_managers_get_it', async () => {
      const subscription = await seed(suspendedDaysAgo(83).build());

      await run(subscription);

      expect(outbox.published[0]?.data).toMatchObject({ recipientEmail: null });
    });
  });

  describe('the purge request (step 2)', () => {
    it('requests_SUSPENSION_AGE_once_the_warning_is_seven_days_old_and_the_deadline_has_passed', async () => {
      const subscription = await seed(
        suspendedDaysAgo(100)
          .withPurgeWarnedAt(new Date(NOW.getTime() - 7 * DAY_MS))
          .build(),
      );

      const result = await run(subscription);

      expect(result.outcome).toBe('PURGE_REQUESTED');
      expect(subscription.purgeRequestedAt).toEqual(NOW);
      expect(jobs.saved[0]).toMatchObject({ reason: 'SUSPENSION_AGE', status: 'REQUESTED' });
      // The sweep has no operator: it writes no audit row.
      expect(audits.saved).toHaveLength(0);
    });

    it('waits_while_the_warning_is_six_days_23_hours_59_old_even_past_the_deadline', async () => {
      const subscription = await seed(
        suspendedDaysAgo(100)
          .withPurgeWarnedAt(new Date(NOW.getTime() - 7 * DAY_MS + 60_000))
          .build(),
      );

      expect((await run(subscription)).outcome).toBe('UNCHANGED');
      expect(jobs.saved).toHaveLength(0);
    });

    it('waits_for_the_deadline_when_the_warning_is_old_but_the_deadline_is_ahead', async () => {
      const subscription = await seed(
        suspendedDaysAgo(85)
          .withPurgeWarnedAt(new Date(NOW.getTime() - 2 * DAY_MS))
          .build(),
      );

      expect((await run(subscription)).outcome).toBe('UNCHANGED');
    });

    it('requests_SELF_SERVICE_DISCARD_for_a_discard_at_exactly_24_hours_with_no_warning', async () => {
      const subscription = await seed(
        new SubscriptionBuilder()
          .withSuspension('SELF_DISCARD', new Date(NOW.getTime() - 24 * HOUR_MS))
          .build(),
      );

      const result = await run(subscription);

      expect(result.outcome).toBe('PURGE_REQUESTED');
      expect(jobs.saved[0]).toMatchObject({ reason: 'SELF_SERVICE_DISCARD' });
      expect(outbox.published.map((e) => e.eventName)).toEqual(['TenantPurgeRequested']);
    });

    it('leaves_a_discard_alone_at_23_hours_59', async () => {
      const subscription = await seed(
        new SubscriptionBuilder()
          .withSuspension('SELF_DISCARD', new Date(NOW.getTime() - 24 * HOUR_MS + 60_000))
          .build(),
      );

      expect((await run(subscription)).outcome).toBe('UNCHANGED');
      expect(jobs.saved).toHaveLength(0);
    });

    it('never_purges_an_unwarned_payment_suspension_by_age_alone_and_a_payment_suspension_is_never_a_discard', async () => {
      const subscription = await seed(suspendedDaysAgo(500).build());
      // Warned in this run, never purged in it (the purge needs a mark at least seven days old).
      await run(subscription);

      expect(subscription.purgeRequestedAt).toBeNull();
      expect(jobs.saved).toHaveLength(0);
    });

    it.each([
      ['an_exempt_tenant', suspendedDaysAgo(400).withExempt(true)],
      [
        'a_tenant_with_a_purge_already_requested',
        suspendedDaysAgo(400).withPurgeRequestedAt(new Date(NOW.getTime() - DAY_MS)),
      ],
      ['an_active_tenant', new SubscriptionBuilder()],
    ])('skips_%s', async (_name, builder) => {
      const subscription = await seed(builder.build());

      expect((await run(subscription)).outcome).toBe('UNCHANGED');
      expect(jobs.saved).toHaveLength(0);
      expect(outbox.published).toHaveLength(0);
    });

    it('a_purge_requested_twice_is_selected_never_again_by_the_second_run', async () => {
      const subscription = await seed(
        suspendedDaysAgo(100)
          .withPurgeWarnedAt(new Date(NOW.getTime() - 8 * DAY_MS))
          .build(),
      );

      await run(subscription);
      const second = await run(subscription);

      expect(second.outcome).toBe('UNCHANGED');
      expect(jobs.saved).toHaveLength(1);
    });
  });

  it('answers_NOT_FOUND_for_a_tenant_without_a_subscription', async () => {
    expect(
      (await useCase.execute({ tenantId: 'missing', correlationId: CORRELATION })).outcome,
    ).toBe('NOT_FOUND');
  });

  it('answers_NOT_FOUND_for_another_tenant_and_leaves_an_eligible_subscription_untouched', async () => {
    const eligible = await seed(suspendedDaysAgo(83).build());

    const result = await useCase.execute({ tenantId: 'other-tenant', correlationId: CORRELATION });

    expect(result.outcome).toBe('NOT_FOUND');
    expect((await subscriptions.findByTenantId(eligible.tenantId))?.purgeWarning7SentAt).toBeNull();
    expect(outbox.published).toEqual([]);
    expect(jobs.saved).toEqual([]);
  });

  it('skips_a_purge_the_coordinator_no_longer_admits_instead_of_failing_the_run', async () => {
    const subscription = await seed(
      new SubscriptionBuilder()
        .withSuspension('OPERATOR', new Date(NOW.getTime() - 100 * DAY_MS))
        .withPurgeWarnedAt(new Date(NOW.getTime() - 8 * DAY_MS))
        .build(),
    );
    // Lifted between the unlocked read and the coordinator's own lock: the coordinator re-reads.
    const original = subscriptions.findByTenantIdForUpdate.bind(subscriptions);
    jest.spyOn(subscriptions, 'findByTenantIdForUpdate').mockImplementation(async (tenantId) => {
      const locked = await original(tenantId);
      locked?.unsuspendOperator(NOW, 'corr', null);
      return locked;
    });

    const result = await run(subscription);

    expect(result.outcome).toBe('NOT_ADMITTED');
    expect(jobs.saved).toHaveLength(0);
    expect(subscription.purgeRequestedAt).toBeNull();
  });
});
