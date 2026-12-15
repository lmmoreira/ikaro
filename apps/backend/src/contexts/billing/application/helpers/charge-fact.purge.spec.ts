import { ChargeBuilder, SubscriptionBuilder } from '../../../../test/builders/billing';
import type { ChargeStatus } from '../../domain/charge.aggregate';
import type { ChargePaid } from '../../domain/events/charge-paid.event';
import { applyChargeFact, type ChargeFact, type ChargeFactContext } from './charge-fact';

// M27-S03b: a fact for a subscription whose purge was requested. São Paulo is UTC-3 with no DST.
const NOW = new Date('2026-03-10T15:00:00Z');
const CTX: ChargeFactContext = {
  now: NOW,
  correlationId: 'corr-purge',
  recipientEmail: 'a@b.test',
};
const PAID: ChargeFact = {
  type: 'PAID',
  method: 'PIX',
  paidAt: new Date('2026-03-10T14:55:00Z'),
  receiptUrl: 'https://receipts.test/r1',
};
const PURGE_AT = new Date('2026-03-09T12:00:00Z');

const period = (status: ChargeStatus = 'PENDING', start = '2026-03-10', end = '2026-04-09') =>
  new ChargeBuilder().withPeriod(start, end).withStatus(status).build();
const recovery = (status: ChargeStatus = 'PENDING') =>
  new ChargeBuilder().asRecovery().withStatus(status).build();
const purging = (status: 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED') => {
  const builder = new SubscriptionBuilder()
    .withStatus(status)
    .withHasEverPaid(true)
    .withCurrentPeriod(new Date('2026-03-10T03:00:00Z'), new Date('2026-04-10T02:59:59Z'))
    .withPurgeRequestedAt(PURGE_AT);
  if (status === 'SUSPENDED')
    builder.withSuspension('NON_PAYMENT', new Date('2026-03-01T03:00:00Z'));
  return builder.build();
};
const snapshot = (s: ReturnType<typeof purging>) => ({
  status: s.status,
  periodEnd: s.currentPeriodEnd?.toISOString(),
  suspensionReason: s.suspensionReason,
  events: s.domainEvents.length,
});

describe('applyChargeFact for a subscription with a purge requested (M27-S03b)', () => {
  describe('a paid fact', () => {
    it.each([
      ['PERIOD', 'ACTIVE', period],
      ['PERIOD', 'PAST_DUE', period],
      ['PERIOD', 'SUSPENDED', period],
      ['RECOVERY', 'PAST_DUE', recovery],
      ['RECOVERY', 'SUSPENDED', recovery],
      ['RECOVERY', 'ACTIVE', recovery],
    ] as const)(
      'paid_fact_for_a_purge_requested_subscription_marks_a_%s_charge_paid_and_leaves_a_%s_subscription_unchanged',
      (_kind, status, makeCharge) => {
        const charge = makeCharge();
        const subscription = purging(status);
        const before = snapshot(subscription);

        const outcome = applyChargeFact(charge, subscription, PAID, CTX);

        expect(outcome).toMatchObject({
          result: 'APPLIED',
          chargeChanged: true,
          subscriptionChanged: false,
          staleRecoveryPaid: false,
          suspendedByReversal: false,
          doublePaid: false,
          reactivated: false,
          paymentDuringPurge: true,
        });
        expect(charge.status).toBe('PAID');
        expect(snapshot(subscription)).toEqual(before);
      },
    );

    it('purge_payment_stores_no_receipt_url_no_recipient_and_purging_true', () => {
      const charge = period();

      applyChargeFact(charge, purging('ACTIVE'), PAID, CTX);

      expect(charge.receiptUrl).toBeNull();
      const event = charge.domainEvents.find((e) => e.eventName === 'ChargePaid') as ChargePaid;
      expect(event.data).toMatchObject({ receiptUrl: null, recipientEmail: null, purging: true });
    });

    it('a payment of a period the subscription already moved past is still recorded PAID (nothing is adjusted)', () => {
      const charge = period('PENDING', '2026-02-10', '2026-03-09');

      const outcome = applyChargeFact(charge, purging('ACTIVE'), PAID, CTX);

      expect(outcome).toMatchObject({
        result: 'APPLIED',
        doublePaid: false,
        paymentDuringPurge: true,
      });
      expect(charge.status).toBe('PAID');
    });

    it('a repeated paid signal changes nothing and raises no alert', () => {
      const outcome = applyChargeFact(period('PAID'), purging('ACTIVE'), PAID, CTX);

      expect(outcome).toMatchObject({ result: 'NO_CHANGE', paymentDuringPurge: false });
    });

    it('revived_cancelled_charge_during_purge_keeps_the_revival_for_the_replacement_but_never_realigns', () => {
      const charge = period('CANCELED', '2026-04-10', '2026-05-09');
      const subscription = purging('ACTIVE');
      const before = snapshot(subscription);

      const outcome = applyChargeFact(charge, subscription, PAID, {
        ...CTX,
        periodSibling: 'OPEN',
      });

      expect(outcome).toMatchObject({
        result: 'APPLIED',
        revived: true,
        realigned: false,
        subscriptionChanged: false,
        paymentDuringPurge: true,
      });
      expect(snapshot(subscription)).toEqual(before);
    });

    it('settled_sibling_during_purge_keeps_today_double_payment_outcome_and_alerts', () => {
      const charge = period('CANCELED', '2026-04-10', '2026-05-09');

      const outcome = applyChargeFact(charge, purging('ACTIVE'), PAID, {
        ...CTX,
        periodSibling: 'SETTLED',
      });

      expect(outcome).toMatchObject({
        result: 'NO_CHANGE',
        chargeChanged: false,
        doublePaid: true,
        revived: false,
        paymentDuringPurge: true,
      });
      expect(charge.status).toBe('CANCELED');
    });

    it('open_sibling_after_period_moved_on_during_purge_keeps_today_outcome_and_alerts', () => {
      const charge = period('CANCELED', '2026-02-10', '2026-03-09');

      const outcome = applyChargeFact(charge, purging('ACTIVE'), PAID, {
        ...CTX,
        periodSibling: 'OPEN',
      });

      expect(outcome).toMatchObject({
        result: 'NO_CHANGE',
        doublePaid: true,
        paymentDuringPurge: true,
      });
      expect(charge.status).toBe('CANCELED');
    });

    it('unmarked_subscription_outcomes_identical_to_today', () => {
      const subscription = new SubscriptionBuilder().withStatus('PAST_DUE').build();

      const outcome = applyChargeFact(period(), subscription, PAID, CTX);

      expect(outcome).toMatchObject({
        subscriptionChanged: true,
        paymentDuringPurge: false,
      });
      expect(subscription.status).toBe('ACTIVE');
    });
  });

  describe('a refund or a lost chargeback', () => {
    it.each(['REFUNDED', 'CHARGEBACK'] as const)(
      '%s_during_purge_records_the_charge_only_no_suspension_and_no_recovery_charge',
      (type) => {
        const charge = period('PAID');
        const subscription = purging('ACTIVE');
        const before = snapshot(subscription);

        const outcome = applyChargeFact(charge, subscription, { type }, CTX);

        expect(outcome).toMatchObject({
          result: 'APPLIED',
          chargeChanged: true,
          subscriptionChanged: false,
          suspendedByReversal: false,
          paymentDuringPurge: false,
        });
        expect(charge.status).toBe(type);
        expect(snapshot(subscription)).toEqual(before);
      },
    );
  });
});
