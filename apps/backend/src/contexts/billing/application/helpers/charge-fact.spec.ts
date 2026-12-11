import {
  ChargeBuilder,
  ChargeLineBuilder,
  SubscriptionBuilder,
  SubscriptionItemBuilder,
} from '../../../../test/builders/billing';
import type { ChargeStatus } from '../../domain/charge.aggregate';
import { applyChargeFact, type ChargeFact, type ChargeFactContext } from './charge-fact';

// São Paulo is UTC-3 with no DST: NOW is 12:00 local on 2026-03-10.
const NOW = new Date('2026-03-10T15:00:00Z');
const CTX: ChargeFactContext = { now: NOW, correlationId: 'corr-fact', recipientEmail: 'a@b.test' };
const PAID: ChargeFact = {
  type: 'PAID',
  method: 'PIX',
  paidAt: new Date('2026-03-10T14:55:00Z'),
  receiptUrl: null,
};
const startOfLocalDay = (day: string): Date => new Date(`${day}T03:00:00Z`);
const endOfLocalDay = (day: string): Date => {
  const next = new Date(`${day}T03:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return new Date(next.getTime() - 1);
};

const period = (status: ChargeStatus = 'PENDING', start = '2026-03-10', end = '2026-04-09') =>
  new ChargeBuilder().withPeriod(start, end).withStatus(status).build();
const recovery = (status: ChargeStatus = 'PENDING') =>
  new ChargeBuilder().asRecovery().withStatus(status).build();
const current = (status: 'ACTIVE' | 'PAST_DUE' | 'TRIALING' = 'ACTIVE') =>
  new SubscriptionBuilder()
    .withStatus(status)
    .withHasEverPaid(true)
    .withCurrentPeriod(startOfLocalDay('2026-03-10'), endOfLocalDay('2026-04-09'))
    .build();

describe('applyChargeFact', () => {
  describe('a paid fact', () => {
    it('applies it to a PERIOD charge and reports both aggregates changed', () => {
      const charge = period();
      const subscription = new SubscriptionBuilder().withStatus('PAST_DUE').build();

      const outcome = applyChargeFact(charge, subscription, PAID, CTX);

      expect(outcome).toMatchObject({
        result: 'APPLIED',
        chargeChanged: true,
        subscriptionChanged: true,
        doublePaid: false,
        suspendedByReversal: false,
      });
      expect(charge.status).toBe('PAID');
      expect(subscription.status).toBe('ACTIVE');
    });

    it('reactivated is true only when the payment took a SUSPENDED subscription out of that status', () => {
      const suspended = () =>
        new SubscriptionBuilder()
          .withStatus('SUSPENDED')
          .withSuspension('NON_PAYMENT', new Date('2026-03-01T03:00:00Z'))
          .build();

      expect(applyChargeFact(recovery(), suspended(), PAID, CTX).reactivated).toBe(true);
      expect(applyChargeFact(period(), suspended(), PAID, CTX).reactivated).toBe(true);
      expect(
        applyChargeFact(
          period(),
          new SubscriptionBuilder().withStatus('PAST_DUE').build(),
          PAID,
          CTX,
        ).reactivated,
      ).toBe(false);
      expect(
        applyChargeFact(
          period(),
          new SubscriptionBuilder()
            .withStatus('SUSPENDED')
            .withSuspension('OPERATOR', new Date('2026-03-01T03:00:00Z'))
            .build(),
          PAID,
          CTX,
        ).reactivated,
      ).toBe(false);
    });

    it('is a no-op on a charge that is already PAID (the later of CONFIRMED / RECEIVED)', () => {
      const outcome = applyChargeFact(period('PAID'), current(), PAID, CTX);

      expect(outcome).toMatchObject({
        result: 'NO_CHANGE',
        chargeChanged: false,
        subscriptionChanged: false,
      });
    });

    it.each(['REFUNDED', 'CHARGEBACK'] as ChargeStatus[])(
      'is ILLEGAL on a %s charge and changes nothing',
      (status) => {
        const subscription = current('PAST_DUE');

        const outcome = applyChargeFact(period(status), subscription, PAID, CTX);

        expect(outcome).toMatchObject({ result: 'ILLEGAL', chargeChanged: false });
        expect(subscription.status).toBe('PAST_DUE');
      },
    );

    it('flags that a stale PERIOD payment reactivated a payment-suspended tenant, so the open recovery charge is cancelled', () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('SUSPENDED')
        .withSuspension('NON_PAYMENT', new Date('2026-03-01T03:00:00Z'))
        .build();

      const outcome = applyChargeFact(period(), subscription, PAID, CTX);

      expect(outcome.staleRecoveryPaid).toBe(true);
      expect(subscription.status).toBe('ACTIVE');
    });

    it('does not flag it for an operator suspension: a payment never lifts that one', () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('SUSPENDED')
        .withSuspension('OPERATOR', new Date('2026-03-01T03:00:00Z'))
        .build();

      const outcome = applyChargeFact(period(), subscription, PAID, CTX);

      expect(outcome.staleRecoveryPaid).toBe(false);
      expect(subscription.status).toBe('SUSPENDED');
    });

    it('records a RECOVERY payment on a tenant that is not suspended as the second payment: REFUNDED', () => {
      const charge = recovery();

      const outcome = applyChargeFact(charge, current(), PAID, CTX);

      expect(outcome).toMatchObject({ result: 'APPLIED', doublePaid: true });
      expect(charge.status).toBe('REFUNDED');
    });

    it('reactivates a suspended tenant with a RECOVERY payment', () => {
      const subscription = new SubscriptionBuilder()
        .withStatus('SUSPENDED')
        .withSuspension('NON_PAYMENT', new Date('2026-03-01T03:00:00Z'))
        .build();

      const outcome = applyChargeFact(recovery(), subscription, PAID, CTX);

      expect(outcome).toMatchObject({ subscriptionChanged: true, doublePaid: false });
      expect(subscription.status).toBe('ACTIVE');
    });

    it('records a stale PERIOD payment, older than the current period, as the second payment and leaves the period alone', () => {
      const charge = period('PENDING', '2026-02-10', '2026-03-09');
      const subscription = current();
      const startBefore = subscription.currentPeriodStart;

      const outcome = applyChargeFact(charge, subscription, PAID, CTX);

      expect(outcome).toMatchObject({
        result: 'APPLIED',
        doublePaid: true,
        subscriptionChanged: false,
      });
      expect(charge.status).toBe('REFUNDED');
      expect(subscription.currentPeriodStart).toEqual(startBefore);
    });
  });

  describe('a refund or a lost chargeback', () => {
    it.each([
      ['REFUNDED', 'REFUNDED'],
      ['CHARGEBACK', 'CHARGEBACK'],
    ] as const)(
      '%s of the current period suspends and flags a recovery charge to create',
      (type, status) => {
        const charge = period('PAID');
        const subscription = current();

        const outcome = applyChargeFact(charge, subscription, { type }, CTX);

        expect(outcome).toMatchObject({
          result: 'APPLIED',
          chargeChanged: true,
          suspendedByReversal: true,
          subscriptionChanged: true,
        });
        expect(charge.status).toBe(status);
        expect(subscription.suspensionReason).toBe('PAYMENT_REVERSED');
      },
    );

    it('records a refund of an older period without suspending', () => {
      const charge = period('PAID', '2026-02-10', '2026-03-09');
      const subscription = current();

      const outcome = applyChargeFact(charge, subscription, { type: 'REFUNDED' }, CTX);

      expect(outcome).toMatchObject({
        result: 'APPLIED',
        chargeChanged: true,
        suspendedByReversal: false,
        subscriptionChanged: false,
      });
      expect(subscription.status).toBe('ACTIVE');
    });

    it('is a no-op when the charge is already in that state (a second event for one refund)', () => {
      const outcome = applyChargeFact(period('REFUNDED'), current(), { type: 'REFUNDED' }, CTX);

      expect(outcome).toMatchObject({
        result: 'NO_CHANGE',
        chargeChanged: false,
        suspendedByReversal: false,
      });
    });

    it('is ILLEGAL for a charge that was never paid', () => {
      const subscription = current();

      const outcome = applyChargeFact(period('PENDING'), subscription, { type: 'REFUNDED' }, CTX);

      expect(outcome.result).toBe('ILLEGAL');
      expect(subscription.status).toBe('ACTIVE');
    });
  });

  describe('a cancelled charge that is paid (UC-114 step 4)', () => {
    const cancelledPeriod = () => period('CANCELED', '2026-04-10', '2026-05-09');

    it('is revived: the charge is the payment, and the outcome says so', () => {
      const outcome = applyChargeFact(cancelledPeriod(), current(), PAID, CTX);

      expect(outcome).toMatchObject({
        result: 'APPLIED',
        chargeChanged: true,
        revived: true,
        doublePaid: false,
      });
    });

    it('a second payment of the same period (its replacement was paid first) changes nothing and is flagged double paid', () => {
      const charge = cancelledPeriod();
      const subscription = current();

      const outcome = applyChargeFact(charge, subscription, PAID, {
        ...CTX,
        periodSibling: 'SETTLED',
      });

      expect(outcome).toMatchObject({
        result: 'NO_CHANGE',
        chargeChanged: false,
        subscriptionChanged: false,
        doublePaid: true,
        revived: false,
      });
      expect(charge.status).toBe('CANCELED');
    });

    it('a cancelled charge of a period the subscription already moved past is a double payment, not a revival', () => {
      const outcome = applyChargeFact(
        period('CANCELED', '2026-02-10', '2026-03-09'),
        current(),
        PAID,
        CTX,
      );

      expect(outcome).toMatchObject({ doublePaid: true, revived: false, realigned: false });
    });

    const withBooking = () => [
      new ChargeLineBuilder().withFeatureKey('HOTSITE').build(),
      new ChargeLineBuilder().withFeatureKey('BOOKING').build(),
    ];
    const since = new Date('2026-01-01T05:00:00Z');

    it('the paid window ends at the start of the day after the period, in the subscription zone (a DST change inside the month)', () => {
      // New York: the clocks change on 2026-03-08, so the period's last local day ends at 04:00Z on 04-01.
      const subscription = new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withTimezone('America/New_York')
        .withHasEverPaid(true)
        .withCurrentPeriod(new Date('2026-02-01T05:00:00Z'), new Date('2026-03-01T04:59:59Z'))
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(since).build(),
          new SubscriptionItemBuilder()
            .withFeatureKey('BOOKING')
            .withStartsAt(since)
            .withEndsAt(new Date('2026-03-01T05:00:00Z'))
            .build(),
        ])
        .build();
      const charge = new ChargeBuilder()
        .withPeriod('2026-03-01', '2026-03-31')
        .withLines(withBooking())
        .withStatus('CANCELED')
        .build();

      const outcome = applyChargeFact(charge, subscription, PAID, CTX);

      expect(outcome.realigned).toBe(true);
      const booking = (at: string) =>
        subscription.entitledAt(new Date(at)).some((e) => e.featureKey === 'BOOKING');
      expect(booking('2026-03-01T05:00:00Z')).toBe(true);
      expect(booking('2026-04-01T03:59:59.999Z')).toBe(true); // the period's last local millisecond
      expect(booking('2026-04-01T04:00:00Z')).toBe(false);
    });

    it('a recovery payment’s paid month ends at the start of the next anchor day', () => {
      const subscription = new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date('2026-03-01T15:00:00Z'))
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(since).build(),
          new SubscriptionItemBuilder()
            .withFeatureKey('BOOKING')
            .withStartsAt(since)
            .withEndsAt(new Date('2026-03-05T15:00:00Z'))
            .build(),
        ])
        .build();
      const charge = new ChargeBuilder()
        .asRecovery()
        .withLines(withBooking())
        .withStatus('CANCELED')
        .build();

      const outcome = applyChargeFact(charge, subscription, PAID, CTX);

      // Paid 2026-03-10 (São Paulo): the month runs to the end of 04-09, the next anchor is 04-10.
      expect(outcome.realigned).toBe(true);
      const booking = (at: string) =>
        subscription.entitledAt(new Date(at)).some((e) => e.featureKey === 'BOOKING');
      expect(booking('2026-04-10T02:59:59.999Z')).toBe(true);
      expect(booking('2026-04-10T03:00:00Z')).toBe(false);
    });

    it('a revived first invoice of a re-trial that only moves plan rows still reports the subscription changed', () => {
      const trialEnd = new Date('2026-03-20T03:00:00Z');
      const subscription = new SubscriptionBuilder()
        .withStatus('TRIALING')
        .withTrialEndsAt(trialEnd)
        .withHasEverPaid(true)
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(trialEnd).build(),
        ])
        .build();
      const charge = new ChargeBuilder()
        .withPeriod('2026-03-20', '2026-04-19')
        .withLines(withBooking())
        .withStatus('CANCELED')
        .build();

      const outcome = applyChargeFact(charge, subscription, PAID, CTX);

      expect(outcome).toMatchObject({ revived: true, realigned: true, subscriptionChanged: true });
    });

    it('negative guarantee: a charge that was never cancelled is never reported revived or realigned', () => {
      const outcome = applyChargeFact(period(), current(), PAID, CTX);

      expect(outcome).toMatchObject({ revived: false, realigned: false });
    });
  });

  describe('a cancelled charge whose period the replacement already holds', () => {
    const flaggedCancelled = () =>
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withProviderReady('ASAAS', 'pay_cancelled')
        .withStatus('CANCELED')
        .withProviderCancelPending()
        .build();

    it('clears the provider-cancel flag and reports the charge changed, so the retry job stops selecting it', () => {
      const charge = flaggedCancelled();

      const outcome = applyChargeFact(charge, current(), PAID, {
        ...CTX,
        periodSibling: 'SETTLED',
      });

      expect(outcome).toMatchObject({ result: 'NO_CHANGE', chargeChanged: true, doublePaid: true });
      expect(charge.status).toBe('CANCELED');
      expect(charge.providerCancelPending).toBe(false);
    });

    it('an unflagged charge is left exactly as it is (nothing to save)', () => {
      const outcome = applyChargeFact(
        period('CANCELED', '2026-04-10', '2026-05-09'),
        current(),
        PAID,
        {
          ...CTX,
          periodSibling: 'SETTLED',
        },
      );

      expect(outcome).toMatchObject({ chargeChanged: false, doublePaid: true });
    });

    it('an open replacement and a period the subscription already moved past: the charge stays CANCELED instead of becoming a second non-cancelled charge', () => {
      const charge = period('CANCELED', '2026-02-10', '2026-03-09');

      const outcome = applyChargeFact(charge, current(), PAID, { ...CTX, periodSibling: 'OPEN' });

      expect(outcome).toMatchObject({ result: 'NO_CHANGE', doublePaid: true, revived: false });
      expect(charge.status).toBe('CANCELED');
    });

    it('an open replacement of a period still to come is the ordinary revival', () => {
      const outcome = applyChargeFact(
        period('CANCELED', '2026-04-10', '2026-05-09'),
        current(),
        PAID,
        { ...CTX, periodSibling: 'OPEN' },
      );

      expect(outcome).toMatchObject({ result: 'APPLIED', revived: true, doublePaid: false });
    });
  });
});
