import { SubscriptionBuilder } from '../../../test/builders/billing';
import { PURGE_WARNING_DAYS } from './billing-constants';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * DAY_MS);

const suspended = (days: number) =>
  new SubscriptionBuilder().withSuspension('NON_PAYMENT', daysAgo(days));

describe('Subscription.markPurgeWarned (UC-132 step 1)', () => {
  it('marks_once_and_raises_one_TenantPurgeWarning_with_the_effective_date', () => {
    const subscription = suspended(83).build();

    const marked = subscription.markPurgeWarned(NOW, 'corr-1', 'billing@example.test');

    expect(marked).toBe(true);
    expect(subscription.purgeWarning7SentAt).toEqual(NOW);
    expect(subscription.domainEvents).toHaveLength(1);
    expect(subscription.domainEvents[0]).toMatchObject({
      eventName: 'TenantPurgeWarning',
      tenantId: subscription.tenantId,
      correlationId: 'corr-1',
      data: {
        subscriptionId: subscription.id,
        daysBefore: PURGE_WARNING_DAYS,
        suspensionReason: 'NON_PAYMENT',
        recipientEmail: 'billing@example.test',
        purgeAt: new Date(NOW.getTime() + 7 * DAY_MS).toISOString(),
      },
    });
  });

  it('a_second_call_the_same_day_changes_nothing_and_raises_no_event', () => {
    const subscription = suspended(83).build();
    subscription.markPurgeWarned(NOW, 'corr-1', null);
    subscription.clearDomainEvents();

    expect(subscription.markPurgeWarned(new Date(NOW.getTime() + 1000), 'corr-2', null)).toBe(
      false,
    );
    expect(subscription.purgeWarning7SentAt).toEqual(NOW);
    expect(subscription.domainEvents).toHaveLength(0);
  });

  it('is_due_at_exactly_seven_days_before_the_90_day_deadline_and_not_a_second_earlier', () => {
    const atBoundary = suspended(83).build();
    const justBefore = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date(daysAgo(83).getTime() + 1000))
      .build();

    expect(atBoundary.isPurgeWarningDue(NOW)).toBe(true);
    expect(justBefore.isPurgeWarningDue(NOW)).toBe(false);
    expect(justBefore.markPurgeWarned(NOW, 'corr-1', null)).toBe(false);
    expect(justBefore.purgeWarning7SentAt).toBeNull();
  });

  it('a_tenant_that_ever_paid_is_warned_from_173_days', () => {
    const paid = (days: number) => suspended(days).withHasEverPaid(true).build();

    expect(paid(173).isPurgeWarningDue(NOW)).toBe(true);
    expect(paid(172).isPurgeWarningDue(NOW)).toBe(false);
  });

  it('a_tenant_overdue_when_the_job_first_runs_is_warned_and_its_date_is_seven_days_away', () => {
    const subscription = suspended(400).build();

    subscription.markPurgeWarned(NOW, 'corr-1', null);

    expect(subscription.purgeAt).toEqual(new Date(NOW.getTime() + 7 * DAY_MS));
  });

  it.each([
    ['a_discarded_tenant', suspended(2).withSuspension('SELF_DISCARD', daysAgo(2))],
    ['an_exempt_tenant', suspended(200).withExempt(true)],
    ['a_tenant_with_a_purge_requested', suspended(200).withPurgeRequestedAt(daysAgo(1))],
    ['an_active_tenant', new SubscriptionBuilder()],
  ])('never_warns_%s', (_name, builder) => {
    const subscription = builder.build();

    expect(subscription.isPurgeWarningDue(NOW)).toBe(false);
    expect(subscription.markPurgeWarned(NOW, 'corr-1', null)).toBe(false);
    expect(subscription.domainEvents).toHaveLength(0);
  });
});

describe('Subscription.purgeAt with the warning mark (UC-132)', () => {
  it('is_the_nominal_deadline_before_the_mark', () => {
    const subscription = suspended(10).build();

    expect(subscription.purgeAt).toEqual(new Date(daysAgo(10).getTime() + 90 * DAY_MS));
    expect(subscription.nominalPurgeAt).toEqual(subscription.purgeAt);
  });

  it('is_the_later_of_the_nominal_deadline_and_the_mark_plus_seven_days', () => {
    const nominal = new Date(daysAgo(83).getTime() + 90 * DAY_MS);
    const early = suspended(83).withPurgeWarnedAt(daysAgo(3)).build();
    const late = suspended(83).withPurgeWarnedAt(daysAgo(-2)).build();

    expect(early.purgeAt).toEqual(nominal);
    expect(late.purgeAt).toEqual(new Date(daysAgo(-2).getTime() + 7 * DAY_MS));
  });

  it('a_discard_is_24_hours_after_the_suspension_and_ignores_any_mark', () => {
    const subscription = new SubscriptionBuilder()
      .withSuspension('SELF_DISCARD', daysAgo(1))
      .build();

    expect(subscription.purgeAt).toEqual(new Date(daysAgo(1).getTime() + DAY_MS));
  });

  it('a_discard_of_a_tenant_already_marked_keeps_suspended_at_plus_24_hours_not_the_mark_floor', () => {
    const subscription = new SubscriptionBuilder()
      .withSuspension('SELF_DISCARD', daysAgo(1))
      .withPurgeWarnedAt(daysAgo(-2))
      .build();

    expect(subscription.purgeAt).toEqual(new Date(daysAgo(1).getTime() + DAY_MS));
  });
});
