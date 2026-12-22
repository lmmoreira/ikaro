import { SubscriptionBuilder } from '../../../test/builders/billing';
import { PURGE_MIN_SUSPENSION_HOURS } from './billing-constants';
import {
  PurgeInProgressError,
  PurgeNotAllowedError,
  PurgeProtectedError,
} from './errors/purge.errors';
import { assertPurgeReasonAdmissible } from './purge-admission';
import type { Subscription } from './subscription.aggregate';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const suspendedFor = (ms: number): Subscription =>
  new SubscriptionBuilder().withSuspension('NON_PAYMENT', new Date(NOW.getTime() - ms)).build();

function refusalOf(act: () => void): PurgeNotAllowedError {
  try {
    act();
  } catch (error) {
    expect(error).toBeInstanceOf(PurgeNotAllowedError);
    return error as PurgeNotAllowedError;
  }
  throw new Error('expected a refusal');
}

describe('Subscription.assertPurgeAdmissible (UC-132, UC-147)', () => {
  it('operator_request_refuses_a_tenant_suspended_23h59_and_accepts_one_suspended_exactly_24h', () => {
    const young = suspendedFor(PURGE_MIN_SUSPENSION_HOURS * HOUR_MS - 60_000);
    const refusal = refusalOf(() => young.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, false));
    expect(refusal.availableAt).toEqual(new Date(NOW.getTime() + 60_000));

    const exact = suspendedFor(PURGE_MIN_SUSPENSION_HOURS * HOUR_MS);
    expect(() => exact.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, false)).not.toThrow();
  });

  it.each(['NON_PAYMENT', 'CANCELED', 'PAYMENT_REVERSED', 'OPERATOR'] as const)(
    'operator_request_accepts_a_%s_suspension_older_than_24h',
    (reason) => {
      const subscription = new SubscriptionBuilder()
        .withSuspension(reason, new Date(NOW.getTime() - 48 * HOUR_MS))
        .build();
      expect(() =>
        subscription.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, false),
      ).not.toThrow();
    },
  );

  it('operator_request_refuses_an_active_tenant_and_an_exempt_tenant_with_no_date', () => {
    const active = new SubscriptionBuilder().withStatus('ACTIVE').build();
    expect(
      refusalOf(() => active.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, false)).availableAt,
    ).toBeNull();

    const exempt = new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true).build();
    expect(
      refusalOf(() => exempt.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, false)).availableAt,
    ).toBeNull();
  });

  it('the_platform_owner_is_refused_with_PurgeProtectedError_before_any_other_rule', () => {
    const eligible = suspendedFor(72 * HOUR_MS);
    expect(() => eligible.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, true)).toThrow(
      PurgeProtectedError,
    );
    const alsoRequested = new SubscriptionBuilder().withPurgeRequestedAt(NOW).build();
    expect(() => alsoRequested.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, true)).toThrow(
      PurgeProtectedError,
    );
  });

  it('purge_requested_at_set_refuses_with_PurgeInProgressError_whatever_became_of_the_job', () => {
    const requested = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 72 * HOUR_MS))
      .withPurgeRequestedAt(new Date(NOW.getTime() - HOUR_MS))
      .build();
    expect(() => requested.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, false)).toThrow(
      PurgeInProgressError,
    );
  });

  it('self_service_discard_is_refused_for_a_payment_suspension_however_old', () => {
    const longSuspended = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 200 * 24 * HOUR_MS))
      .withPurgeWarnedAt(new Date(NOW.getTime() - 30 * 24 * HOUR_MS))
      .withHasEverPaid(true)
      .build();
    const refusal = refusalOf(() =>
      longSuspended.assertPurgeAdmissible('SELF_SERVICE_DISCARD', NOW, false),
    );
    expect(refusal.availableAt).toBeNull();
  });

  describe('SUSPENSION_AGE (UC-132): the nominal deadline and a warning at least seven days old', () => {
    const DAY = 24 * HOUR_MS;
    const warnedSuspension = (suspendedDaysAgo: number, warnedDaysAgo: number | null) =>
      new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - suspendedDaysAgo * DAY))
        .withPurgeWarnedAt(
          warnedDaysAgo === null ? null : new Date(NOW.getTime() - warnedDaysAgo * DAY),
        )
        .build();
    const admit = (s: Subscription) => s.assertPurgeAdmissible('SUSPENSION_AGE', NOW, false);

    it('admits_a_never_paid_tenant_past_90_days_warned_exactly_7_days_ago', () => {
      expect(() => admit(warnedSuspension(90, 7))).not.toThrow();
    });

    it('refuses_a_warning_marked_6_days_23h59_ago_and_names_when_it_is_eligible', () => {
      const warnedAt = new Date(NOW.getTime() - 7 * DAY + 60_000);
      const subscription = new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 120 * DAY))
        .withPurgeWarnedAt(warnedAt)
        .build();
      const refusal = refusalOf(() => admit(subscription));
      expect(refusal.availableAt).toEqual(new Date(warnedAt.getTime() + 7 * DAY));
    });

    it('refuses_age_alone_without_a_warning_mark_and_gives_no_date', () => {
      expect(refusalOf(() => admit(warnedSuspension(400, null))).availableAt).toBeNull();
    });

    it('refuses_before_the_nominal_deadline_even_with_an_old_warning_and_names_the_deadline', () => {
      const subscription = warnedSuspension(89, 30);
      const refusal = refusalOf(() => admit(subscription));
      expect(refusal.availableAt).toEqual(subscription.nominalPurgeAt);
    });

    it('needs_180_days_for_a_tenant_that_ever_paid', () => {
      const paid = (days: number) =>
        new SubscriptionBuilder()
          .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - days * DAY))
          .withPurgeWarnedAt(new Date(NOW.getTime() - 30 * DAY))
          .withHasEverPaid(true)
          .build();
      expect(() => admit(paid(180))).not.toThrow();
      refusalOf(() => admit(paid(179)));
    });

    it('refuses_an_exempt_a_discarded_and_an_active_tenant', () => {
      const exempt = new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 400 * DAY))
        .withPurgeWarnedAt(new Date(NOW.getTime() - 30 * DAY))
        .withExempt(true)
        .build();
      const discarded = new SubscriptionBuilder()
        .withSuspension('SELF_DISCARD', new Date(NOW.getTime() - 400 * DAY))
        .withPurgeWarnedAt(new Date(NOW.getTime() - 30 * DAY))
        .build();
      refusalOf(() => admit(exempt));
      refusalOf(() => admit(discarded));
      refusalOf(() => admit(new SubscriptionBuilder().build()));
    });
  });

  it('a_reason_missing_from_the_rule_table_throws_and_never_admits', () => {
    const facts = {
      status: 'SUSPENDED',
      suspendedAt: new Date(NOW.getTime() - 72 * HOUR_MS),
      exempt: false,
      suspensionReason: 'NON_PAYMENT',
      hasEverPaid: false,
      nominalPurgeAt: new Date(NOW.getTime() + 18 * 24 * HOUR_MS),
      purgeWarnedAt: null,
    } as const;
    expect(() => assertPurgeReasonAdmissible('OPERATOR_REQUEST', facts, NOW, {})).toThrow(
      PurgeNotAllowedError,
    );
  });

  it('assertPurgeAdmissible_changes_nothing', () => {
    const subscription = suspendedFor(72 * HOUR_MS);
    subscription.assertPurgeAdmissible('OPERATOR_REQUEST', NOW, false);
    expect(subscription.purgeRequestedAt).toBeNull();
    expect(subscription.domainEvents).toHaveLength(0);
  });
});
