import { SubscriptionBuilder } from '../../../test/builders/billing';
import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import {
  AlreadyCancellingError,
  CancelNotAllowedError,
  ReactivateNotAllowedError,
} from './errors/subscription-lifecycle.errors';
import type { SubscriptionStatus } from './subscription.types';

// Subscription timezone is America/Sao_Paulo (UTC-3, no DST).
const NOW = new Date('2026-03-10T15:00:00Z');
const CORRELATION = 'corr-cancel';
const EMAIL = 'billing@example.test';
// The end of the paid period 2026-03-31 in São Paulo.
const CANCEL_AT = new Date('2026-04-01T02:59:59.999Z');

describe('Subscription — cancel and reactivate (UC-133, UC-134)', () => {
  describe('scheduleCancel', () => {
    it('sets cancelAt and raises SubscriptionCancelled (immediate: false), with no suspension', () => {
      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();

      subscription.scheduleCancel(CANCEL_AT, CORRELATION, EMAIL);

      expect(subscription.cancelAt).toEqual(CANCEL_AT);
      expect(subscription.status).toBe('ACTIVE');
      expect(subscription.domainEvents).toHaveLength(1);
      expect(subscription.domainEvents[0]).toMatchObject({
        eventName: 'SubscriptionCancelled',
        correlationId: CORRELATION,
        data: {
          subscriptionId: subscription.id,
          cancelAt: CANCEL_AT.toISOString(),
          immediate: false,
          recipientEmail: EMAIL,
        },
      });
    });

    it('refuses a second cancel while one is scheduled (A1)', () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withCancelAt(CANCEL_AT)
        .build();

      expect(() => subscription.scheduleCancel(CANCEL_AT, CORRELATION, EMAIL)).toThrow(
        AlreadyCancellingError,
      );
      expect(subscription.domainEvents).toEqual([]);
    });
  });

  describe('cancelNow', () => {
    it.each<SubscriptionStatus>(['PAST_DUE', 'TRIALING'])(
      '%s is suspended at once with reason CANCELED and raises both events',
      (status) => {
        const subscription = new SubscriptionBuilder().withStatus(status).build();

        subscription.cancelNow(NOW, CORRELATION, EMAIL);

        expect(subscription.status).toBe('SUSPENDED');
        expect(subscription.suspensionReason).toBe('CANCELED');
        expect(subscription.suspendedAt).toEqual(NOW);
        expect(subscription.cancelAt).toBeNull();
        expect(subscription.domainEvents.map((event) => event.eventName)).toEqual([
          'SubscriptionCancelled',
          'SubscriptionSuspended',
        ]);
        expect(subscription.domainEvents[0]).toMatchObject({
          data: { cancelAt: NOW.toISOString(), immediate: true },
        });
        expect(subscription.domainEvents[1]).toMatchObject({ data: { reason: 'CANCELED' } });
      },
    );
  });

  describe('the refusals (negative guarantees: nothing changes)', () => {
    it.each<[string, () => SubscriptionBuilder, unknown]>([
      ['an exempt subscription', () => new SubscriptionBuilder().withExempt(true), 'EXEMPT'],
      [
        'a payment suspension',
        () => new SubscriptionBuilder().withSuspension('NON_PAYMENT', NOW),
        'SUSPENDED',
      ],
      [
        'an operator suspension',
        () => new SubscriptionBuilder().withSuspension('OPERATOR', NOW),
        'SUSPENDED',
      ],
    ])('cannot cancel %s', (_label, build, reason) => {
      const subscription = build().build();

      expect(() => subscription.scheduleCancel(CANCEL_AT, CORRELATION, EMAIL)).toThrow(
        expect.objectContaining({ reason }),
      );
      expect(() => subscription.cancelNow(NOW, CORRELATION, EMAIL)).toThrow(CancelNotAllowedError);
      expect(subscription.cancelAt).toBeNull();
      expect(subscription.domainEvents).toEqual([]);
    });
  });

  describe('canCancel (M26-S40: the billing page decides its button from the aggregate)', () => {
    const rows: ReadonlyArray<[string, () => SubscriptionBuilder, boolean]> = [
      ['a trial', () => new SubscriptionBuilder().withStatus('TRIALING'), true],
      ['an active subscription', () => new SubscriptionBuilder().withStatus('ACTIVE'), true],
      [
        'a PAST_DUE subscription (an immediate cancel)',
        () => new SubscriptionBuilder().withStatus('PAST_DUE'),
        true,
      ],
      ['an exempt subscription', () => new SubscriptionBuilder().withExempt(true), false],
      [
        'a payment suspension',
        () => new SubscriptionBuilder().withSuspension('NON_PAYMENT', NOW),
        false,
      ],
      [
        'an operator suspension',
        () => new SubscriptionBuilder().withSuspension('OPERATOR', NOW),
        false,
      ],
      [
        'a cancel already scheduled',
        () => new SubscriptionBuilder().withStatus('ACTIVE').withCancelAt(CANCEL_AT),
        false,
      ],
    ];

    it.each(rows)('is %s → %s', (_label, build, expected) => {
      expect(build().build().canCancel).toBe(expected);
    });

    // The flag and the refusal are one rule: this fails if either is edited alone.
    it.each(rows)('agrees with assertCancellable for %s', (_label, build) => {
      const subscription = build().build();
      const refused = (() => {
        try {
          subscription.assertCancellable();
          return false;
        } catch {
          return true;
        }
      })();

      expect(subscription.canCancel).toBe(!refused);
    });
  });

  describe('canCancel follows every transition that moves its inputs', () => {
    it('is false once a cancel is scheduled and true again after the undo', () => {
      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();

      subscription.scheduleCancel(CANCEL_AT, CORRELATION, EMAIL);
      expect(subscription.canCancel).toBe(false);

      subscription.clearCancel(false);
      expect(subscription.canCancel).toBe(true);
    });

    it('is false after an immediate cancel (suspended) and after an exemption, true after the exemption is cleared', () => {
      const cancelled = new SubscriptionBuilder().withStatus('PAST_DUE').build();
      cancelled.cancelNow(NOW, CORRELATION, EMAIL);
      expect(cancelled.canCancel).toBe(false);

      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
      subscription.setExempt(NOW, 'operator', CORRELATION);
      expect(subscription.canCancel).toBe(false);
      subscription.clearExempt(NOW, 'operator', false);
      expect(subscription.canCancel).toBe(true);
    });

    it('stays true when an active subscription goes PAST_DUE, and is true again once an operator lifts a suspension', () => {
      const pastDue = new SubscriptionBuilder().withStatus('ACTIVE').build();
      pastDue.markPastDue(NOW, CORRELATION, EMAIL);
      expect(pastDue.canCancel).toBe(true);

      const suspended = new SubscriptionBuilder().withSuspension('OPERATOR', NOW).build();
      expect(suspended.canCancel).toBe(false);
      suspended.unsuspendOperator(NOW, CORRELATION, EMAIL);
      expect(suspended.canCancel).toBe(true);
    });
  });

  describe('cancelledPeriodStart and cancelScheduled', () => {
    it('is the first day after the paid period, in the subscription zone', () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withCancelAt(CANCEL_AT)
        .build();

      expect(subscription.cancelledPeriodStart?.value).toBe('2026-04-01');
      expect(subscription.cancelScheduled).toBe(true);
    });

    it('is null without a scheduled cancel, and a suspended subscription is no longer "cancelling"', () => {
      expect(new SubscriptionBuilder().build().cancelledPeriodStart).toBeNull();
      const suspended = new SubscriptionBuilder()
        .withSuspension('CANCELED', NOW)
        .withCancelAt(CANCEL_AT)
        .build();

      expect(suspended.cancelScheduled).toBe(false);
    });
  });

  describe('paidChargesFrom (the lifecycle bound of the cancel date)', () => {
    it('is the day the trial ends while TRIALING: that is where its first invoice starts', () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withTrialEndsAt(new Date('2026-03-24T03:00:00Z'))
        .build();

      expect(subscription.paidChargesFrom?.value).toBe('2026-03-24');
    });

    it('is the day the current period starts once it is running', () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withTrialEndsAt(null)
        .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), CANCEL_AT)
        .build();

      expect(subscription.paidChargesFrom?.value).toBe('2026-03-01');
    });

    it('is null without a trial or a period', () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withTrialEndsAt(null)
        .build();

      expect(subscription.paidChargesFrom).toBeNull();
    });
  });

  describe('reactivationPath', () => {
    it.each<[string, () => SubscriptionBuilder, 'CLEAR_CANCEL' | 'RECOVERY']>([
      [
        'a scheduled cancel',
        () => new SubscriptionBuilder().withStatus('ACTIVE').withCancelAt(CANCEL_AT),
        'CLEAR_CANCEL',
      ],
      [
        'a scheduled cancel on a subscription that went PAST_DUE since',
        () => new SubscriptionBuilder().withStatus('PAST_DUE').withCancelAt(CANCEL_AT),
        'CLEAR_CANCEL',
      ],
      [
        'NON_PAYMENT',
        () => new SubscriptionBuilder().withSuspension('NON_PAYMENT', NOW),
        'RECOVERY',
      ],
      [
        'PAYMENT_REVERSED',
        () => new SubscriptionBuilder().withSuspension('PAYMENT_REVERSED', NOW),
        'RECOVERY',
      ],
      [
        'CANCELED, even with the old cancelAt still stored',
        () => new SubscriptionBuilder().withSuspension('CANCELED', NOW).withCancelAt(CANCEL_AT),
        'RECOVERY',
      ],
    ])('%s → %s', (_label, build, path) => {
      expect(build().build().reactivationPath(NOW)).toBe(path);
    });

    it.each<[string, () => SubscriptionBuilder, string]>([
      [
        'an operator suspension (only the operator lifts it)',
        () => new SubscriptionBuilder().withSuspension('OPERATOR', NOW),
        'OPERATOR_SUSPENSION',
      ],
      [
        'an active subscription with nothing scheduled',
        () => new SubscriptionBuilder().withStatus('ACTIVE'),
        'NOTHING_TO_REACTIVATE',
      ],
      [
        'an exempt subscription',
        () => new SubscriptionBuilder().withExempt(true),
        'NOTHING_TO_REACTIVATE',
      ],
    ])('refuses %s', (_label, build, reason) => {
      const subscription = build().build();

      expect(() => subscription.reactivationPath(NOW)).toThrow(ReactivateNotAllowedError);
      expect(() => subscription.reactivationPath(NOW)).toThrow(expect.objectContaining({ reason }));
    });

    describe('a scheduled cancel whose date has passed', () => {
      const scheduled = (status: SubscriptionStatus) =>
        new SubscriptionBuilder().withStatus(status).withCancelAt(CANCEL_AT).build();
      const justBefore = new Date(CANCEL_AT.getTime() - 1);

      it.each<SubscriptionStatus>(['ACTIVE', 'PAST_DUE', 'TRIALING'])(
        'a %s subscription is refused at cancelAt, the same boundary as the sweep',
        (status) => {
          const subscription = scheduled(status);

          expect(() => subscription.reactivationPath(CANCEL_AT)).toThrow(
            expect.objectContaining({ reason: 'CANCELLATION_DUE' }),
          );
          expect(() => subscription.reactivationPath(CANCEL_AT)).toThrow(ReactivateNotAllowedError);
        },
      );

      it('is still undoable one millisecond before cancelAt', () => {
        expect(scheduled('ACTIVE').reactivationPath(justBefore)).toBe('CLEAR_CANCEL');
      });

      it('stays refused long after cancelAt, until the sweep suspends it', () => {
        const later = new Date(CANCEL_AT.getTime() + 3 * 24 * 60 * 60 * 1000);

        expect(() => scheduled('ACTIVE').reactivationPath(later)).toThrow(
          expect.objectContaining({ reason: 'CANCELLATION_DUE' }),
        );
      });

      it('is the recovery path once the sweep has suspended it (CANCELED, old cancelAt stored)', () => {
        const suspended = new SubscriptionBuilder()
          .withSuspension('CANCELED', CANCEL_AT)
          .withCancelAt(CANCEL_AT)
          .build();

        expect(suspended.reactivationPath(CANCEL_AT)).toBe('RECOVERY');
      });
    });
  });

  describe('a payment beyond a scheduled cancel (the invoice the cancel closed, paid anyway)', () => {
    const scheduled = () =>
      new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withCurrentPeriod(new Date('2026-03-01T03:00:00Z'), CANCEL_AT)
        .withCancelAt(CANCEL_AT)
        .build();
    const pay = (subscription: ReturnType<typeof scheduled>, start: string, end: string) =>
      subscription.markPeriodPaid(
        CalendarDate.reconstitute(start),
        CalendarDate.reconstitute(end),
        NOW,
        CORRELATION,
        EMAIL,
      );

    it('moves cancelAt to the end of the paid period and keeps the cancel scheduled', () => {
      const subscription = scheduled();

      pay(subscription, '2026-04-01', '2026-04-30');

      expect(subscription.cancelAt).toEqual(new Date('2026-05-01T02:59:59.999Z'));
      expect(subscription.currentPeriodEnd).toEqual(new Date('2026-05-01T02:59:59.999Z'));
      expect(subscription.status).toBe('ACTIVE');
    });

    it('never moves it back: a payment for an older period leaves cancelAt where it is', () => {
      const subscription = scheduled();

      pay(subscription, '2026-02-01', '2026-02-28');

      expect(subscription.cancelAt).toEqual(CANCEL_AT);
    });
  });

  describe('clearCancel', () => {
    const scheduled = (nextDueDate: string | null) =>
      new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withCancelAt(CANCEL_AT)
        .withNextDueDate(nextDueDate)
        .build();

    it('clears cancelAt and raises no event', () => {
      const subscription = scheduled('2026-04-01');

      subscription.clearCancel(true);

      expect(subscription.cancelAt).toBeNull();
      expect(subscription.domainEvents).toEqual([]);
    });

    it('moves a due date that was advanced past the cancelled period back to its start', () => {
      const subscription = scheduled('2026-05-01');

      subscription.clearCancel(true);

      expect(subscription.nextDueDate?.value).toBe('2026-04-01');
    });

    it('leaves the due date alone when a live charge holds the period (restorePeriod false)', () => {
      const subscription = scheduled('2026-05-01');

      subscription.clearCancel(false);

      expect(subscription.nextDueDate?.value).toBe('2026-05-01');
    });

    it('never moves the due date forward: one already before the cancelled period stays', () => {
      const subscription = scheduled('2026-03-15');
      subscription.clearCancel(true);
      expect(subscription.nextDueDate).toEqual(CalendarDate.reconstitute('2026-03-15'));
    });

    it('leaves a due date that already is the cancelled period start where it is', () => {
      const subscription = scheduled('2026-04-01');
      subscription.clearCancel(true);
      expect(subscription.nextDueDate).toEqual(CalendarDate.reconstitute('2026-04-01'));
    });

    it('refuses when nothing is scheduled', () => {
      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();

      expect(() => subscription.clearCancel(true)).toThrow(ReactivateNotAllowedError);
    });
  });
});
