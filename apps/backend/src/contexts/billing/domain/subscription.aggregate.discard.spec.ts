import { SubscriptionBuilder, SubscriptionItemBuilder } from '../../../test/builders/billing';
import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import { DiscardNotAllowedError, PurgeInProgressError } from './errors/purge.errors';
import type { SuspensionReason } from './subscription.types';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const CORRELATION = 'corr-discard';
const hoursAgo = (hours: number): Date => new Date(NOW.getTime() - hours * HOUR_MS);

describe('Subscription — discard (UC-141)', () => {
  describe('a TRIALING tenant', () => {
    it('is_suspended_with_SELF_DISCARD_at_now_and_raises_one_SubscriptionSuspended_with_no_recipient', () => {
      const subscription = new SubscriptionBuilder().withStatus('TRIALING').build();

      expect(subscription.discard(NOW, CORRELATION)).toBe(true);

      expect(subscription.status).toBe('SUSPENDED');
      expect(subscription.suspensionReason).toBe('SELF_DISCARD');
      expect(subscription.suspendedAt).toEqual(NOW);
      expect(subscription.purgeAt).toEqual(new Date(NOW.getTime() + 24 * HOUR_MS));
      expect(subscription.domainEvents).toHaveLength(1);
      expect(subscription.domainEvents[0]).toMatchObject({
        eventName: 'SubscriptionSuspended',
        correlationId: CORRELATION,
        data: {
          subscriptionId: subscription.id,
          reason: 'SELF_DISCARD',
          suspendedAt: NOW.toISOString(),
          purgeAt: new Date(NOW.getTime() + 24 * HOUR_MS).toISOString(),
          recipientEmail: null,
        },
      });
    });
  });

  describe.each(['NON_PAYMENT', 'CANCELED'] as const)(
    'a never-paid tenant suspended for %s',
    (reason) => {
      it('keeps_its_suspended_at_and_only_the_reason_changes', () => {
        const suspendedAt = hoursAgo(50);
        const subscription = new SubscriptionBuilder().withSuspension(reason, suspendedAt).build();

        expect(subscription.discard(NOW, CORRELATION)).toBe(true);

        expect(subscription.suspensionReason).toBe('SELF_DISCARD');
        expect(subscription.suspendedAt).toEqual(suspendedAt);
        expect(subscription.purgeAt).toEqual(new Date(suspendedAt.getTime() + 24 * HOUR_MS));
        expect(subscription.domainEvents[0]).toMatchObject({
          eventName: 'SubscriptionSuspended',
          data: {
            reason: 'SELF_DISCARD',
            suspendedAt: suspendedAt.toISOString(),
            recipientEmail: null,
          },
        });
      });
    },
  );

  describe('refusals', () => {
    it.each(['OPERATOR', 'PAYMENT_REVERSED'] as const)(
      'refuses_a_%s_suspension',
      (reason: SuspensionReason) => {
        const subscription = new SubscriptionBuilder().withSuspension(reason, hoursAgo(5)).build();
        expect(() => subscription.discard(NOW, CORRELATION)).toThrow(DiscardNotAllowedError);
        expect(subscription.suspensionReason).toBe(reason);
        expect(subscription.domainEvents).toHaveLength(0);
      },
    );

    it('refuses_an_ever_paid_tenant_in_every_state', () => {
      const paidTrial = new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withHasEverPaid(true)
        .build();
      const paidSuspended = new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', hoursAgo(5))
        .withHasEverPaid(true)
        .build();
      expect(() => paidTrial.discard(NOW, CORRELATION)).toThrow(DiscardNotAllowedError);
      expect(() => paidSuspended.discard(NOW, CORRELATION)).toThrow(DiscardNotAllowedError);
    });

    it('refuses_an_exempt_tenant', () => {
      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').withExempt(true).build();
      expect(() => subscription.discard(NOW, CORRELATION)).toThrow(DiscardNotAllowedError);
    });

    it.each(['ACTIVE', 'PAST_DUE'] as const)('refuses_a_%s_tenant', (status) => {
      const subscription = new SubscriptionBuilder().withStatus(status).build();
      expect(() => subscription.discard(NOW, CORRELATION)).toThrow(DiscardNotAllowedError);
    });

    it('refuses_with_PurgeInProgressError_once_a_purge_was_requested_even_for_a_discarded_tenant', () => {
      const subscription = new SubscriptionBuilder()
        .withSuspension('SELF_DISCARD', hoursAgo(30))
        .withPurgeRequestedAt(hoursAgo(1))
        .build();
      expect(() => subscription.discard(NOW, CORRELATION)).toThrow(PurgeInProgressError);
    });
  });

  describe('a second discard', () => {
    it('is_a_no_op_that_keeps_the_instant_and_raises_no_second_event', () => {
      const suspendedAt = hoursAgo(3);
      const subscription = new SubscriptionBuilder()
        .withSuspension('SELF_DISCARD', suspendedAt)
        .build();

      expect(subscription.discard(NOW, CORRELATION)).toBe(false);

      expect(subscription.suspendedAt).toEqual(suspendedAt);
      expect(subscription.purgeAt).toEqual(new Date(suspendedAt.getTime() + 24 * HOUR_MS));
      expect(subscription.domainEvents).toHaveLength(0);
    });
  });

  describe('canDiscard', () => {
    it('is_true_only_where_discard_would_change_something', () => {
      expect(new SubscriptionBuilder().withStatus('TRIALING').build().canDiscard).toBe(true);
      expect(
        new SubscriptionBuilder().withSuspension('NON_PAYMENT', hoursAgo(5)).build().canDiscard,
      ).toBe(true);
      expect(
        new SubscriptionBuilder().withSuspension('CANCELED', hoursAgo(5)).build().canDiscard,
      ).toBe(true);
    });

    it('is_false_for_exempt_ever_paid_operator_active_discarded_and_purging_tenants', () => {
      const cases = [
        new SubscriptionBuilder().withStatus('TRIALING').withExempt(true),
        new SubscriptionBuilder().withStatus('TRIALING').withHasEverPaid(true),
        new SubscriptionBuilder().withSuspension('OPERATOR', hoursAgo(5)),
        new SubscriptionBuilder().withSuspension('SELF_DISCARD', hoursAgo(5)),
        new SubscriptionBuilder().withStatus('ACTIVE'),
        new SubscriptionBuilder()
          .withSuspension('NON_PAYMENT', hoursAgo(5))
          .withPurgeRequestedAt(hoursAgo(1)),
      ];
      for (const builder of cases) expect(builder.build().canDiscard).toBe(false);
    });
  });

  describe('paying the trial invoice of a discarded trial', () => {
    it('lifts the discard and opens the selection that waited for the trial end, so the tenant is entitled', () => {
      const trialEndsAt = new Date(NOW.getTime() + 10 * 24 * HOUR_MS);
      const subscription = new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withTrialEndsAt(trialEndsAt)
        .withItems([new SubscriptionItemBuilder().withStartsAt(trialEndsAt).build()])
        .build();
      subscription.discard(NOW, CORRELATION);
      expect(subscription.entitledAt(NOW)).toEqual([]);

      subscription.markPeriodPaid(
        CalendarDate.reconstitute('2026-12-10'),
        CalendarDate.reconstitute('2027-01-09'),
        NOW,
        CORRELATION,
        null,
      );

      expect(subscription.status).toBe('ACTIVE');
      expect(subscription.suspensionReason).toBeNull();
      expect(subscription.entitledAt(NOW).length).toBeGreaterThan(0);
    });
  });

  describe('the ordinary rules still apply to a discarded tenant (undo = UC-134)', () => {
    it('reactivationPath_is_RECOVERY_so_the_manager_can_pay_to_come_back', () => {
      const subscription = new SubscriptionBuilder()
        .withSuspension('SELF_DISCARD', hoursAgo(2))
        .build();
      expect(subscription.reactivationPath(NOW)).toBe('RECOVERY');
    });
  });
});
