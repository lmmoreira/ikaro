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

  it.each(['SUSPENSION_AGE', 'SELF_SERVICE_DISCARD'] as const)(
    '%s_is_refused_even_for_a_fully_eligible_tenant',
    (reason) => {
      const longSuspended = new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 200 * 24 * HOUR_MS))
        .withPurgeWarnings(
          new Date(NOW.getTime() - 100 * 24 * HOUR_MS),
          new Date(NOW.getTime() - 30 * 24 * HOUR_MS),
        )
        .withHasEverPaid(true)
        .build();
      const refusal = refusalOf(() => longSuspended.assertPurgeAdmissible(reason, NOW, false));
      expect(refusal.availableAt).toBeNull();

      const neverPaid = suspendedFor(25 * HOUR_MS);
      refusalOf(() => neverPaid.assertPurgeAdmissible(reason, NOW, false));
    },
  );

  it('a_reason_missing_from_the_rule_table_throws_and_never_admits', () => {
    const facts = {
      status: 'SUSPENDED',
      suspendedAt: new Date(NOW.getTime() - 72 * HOUR_MS),
      exempt: false,
      suspensionReason: 'NON_PAYMENT',
      hasEverPaid: false,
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
