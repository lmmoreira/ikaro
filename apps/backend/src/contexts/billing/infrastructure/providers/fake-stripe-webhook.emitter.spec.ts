import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import {
  chargeIdOf,
  FAKE_STRIPE_API_VERSION,
  FakeStripeWebhookEmitter,
} from './fake-stripe-webhook.emitter';
import type { FakeCharge, FakeChargeEvent } from './fake-billing.types';
import { normalizeStripeWebhook } from './stripe-event-normalizer';

const NOW = new Date('2026-11-11T12:00:00.000Z');

const charge = (overrides: Partial<FakeCharge> = {}): FakeCharge => ({
  id: 'in_fake_abc',
  paymentId: 'pi_fake_abc',
  customerId: 'cus_fake_1',
  externalReference: '01a2bdf9-a849-70b1-bad0-69e2e251cd16',
  amountMinor: 4900,
  dueDate: '2026-11-18',
  paymentUrl: 'https://fake.invalid/in_fake_abc',
  state: 'PENDING',
  paymentMethod: null,
  paidAt: null,
  disputeOpen: false,
  refundedMinor: 0,
  ...overrides,
});

const parsed = (emitter: FakeStripeWebhookEmitter, event: FakeChargeEvent, subject = charge()) =>
  emitter.build(event, subject).map((delivery) => JSON.parse(delivery.body));

describe('FakeStripeWebhookEmitter', () => {
  let emitter: FakeStripeWebhookEmitter;

  beforeEach(() => {
    emitter = new FakeStripeWebhookEmitter(new FixedClock(NOW));
  });

  it('declares the events Stripe never sends unsupported: a card settling and an overdue invoice', () => {
    expect(emitter.supports('CARD_SETTLED')).toBe(false);
    expect(emitter.supports('OVERDUE')).toBe(false);
    expect(
      (
        [
          'CREATED',
          'PAID',
          'CANCELED',
          'REFUNDED',
          'DISPUTE_OPENED',
          'CHARGEBACK',
          'DISPUTE_WON',
          'PAYMENT_FAILED',
        ] as const
      ).every((kind) => emitter.supports(kind)),
    ).toBe(true);
  });

  it('refuses to build an event it does not support', () => {
    expect(() => emitter.build({ kind: 'OVERDUE' }, charge())).toThrow(
      /Stripe has no OVERDUE event/,
    );
  });

  it('sends invoice.created and invoice.finalized at creation, then invoice.paid among the payment events', () => {
    const created = parsed(emitter, { kind: 'CREATED' });
    const paid = parsed(emitter, { kind: 'PAID', method: 'CARD' }, charge({ state: 'PAID' }));

    expect(created.map((event) => event.type)).toEqual(['invoice.created', 'invoice.finalized']);
    expect(paid.map((event) => event.type)).toEqual([
      'charge.succeeded',
      'invoice.paid',
      'invoice.payment_succeeded',
    ]);
  });

  it('puts our charge id in the invoice metadata and the amount paid on invoice.paid', () => {
    const [, invoicePaid] = parsed(emitter, { kind: 'PAID', method: 'CARD' }, charge());

    expect(invoicePaid.data.object).toMatchObject({
      id: 'in_fake_abc',
      customer: 'cus_fake_1',
      amount_paid: 4900,
      amount_due: 0,
      metadata: { chargeId: '01a2bdf9-a849-70b1-bad0-69e2e251cd16' },
    });
  });

  it('stamps every body with the probe API version, the clock time and a unique evt_ id', () => {
    const bodies = [
      ...parsed(emitter, { kind: 'CREATED' }),
      ...parsed(emitter, { kind: 'PAID', method: 'CARD' }),
    ];

    expect(new Set(bodies.map((body) => body.id)).size).toBe(bodies.length);
    for (const body of bodies) {
      expect(body.id).toMatch(/^evt_[0-9a-f]{24}$/);
      expect(body.api_version).toBe(FAKE_STRIPE_API_VERSION);
      expect(body.created).toBe(Math.floor(NOW.getTime() / 1000));
    }
  });

  it('never reissues an id across instances: each instance has its own salt', () => {
    const other = new FakeStripeWebhookEmitter(new FixedClock(NOW));

    expect(parsed(emitter, { kind: 'CREATED' })[0].id).not.toBe(
      parsed(other, { kind: 'CREATED' })[0].id,
    );
  });

  it('sends a void as invoice.voided', () => {
    expect(parsed(emitter, { kind: 'CANCELED' }).map((event) => event.type)).toEqual([
      'invoice.voided',
    ]);
  });

  it('sends a failed attempt as invoice.payment_failed on an open invoice', () => {
    const [failed] = parsed(emitter, { kind: 'PAYMENT_FAILED' });

    expect(failed.type).toBe('invoice.payment_failed');
    expect(failed.data.object).toMatchObject({ status: 'open', amount_paid: 0 });
  });

  describe('a refund', () => {
    it('sends charge.refunded with the cumulative amount and the PaymentIntent, then refund.created with that refund only', () => {
      const [refunded, refund] = parsed(
        emitter,
        { kind: 'REFUNDED', full: false, refundMinor: 1225 },
        charge({ state: 'PAID', refundedMinor: 2450 }),
      );

      expect(refunded.type).toBe('charge.refunded');
      expect(refunded.data.object).toMatchObject({
        payment_intent: 'pi_fake_abc',
        customer: 'cus_fake_1',
        amount: 4900,
        amount_refunded: 2450,
        refunded: false,
      });
      expect(refund.type).toBe('refund.created');
      expect(refund.data.object).toMatchObject({ amount: 1225, payment_intent: 'pi_fake_abc' });
    });

    it('flags the charge refunded once the whole amount is back', () => {
      const [refunded] = parsed(
        emitter,
        { kind: 'REFUNDED', full: true, refundMinor: 2450 },
        charge({ state: 'REFUNDED', refundedMinor: 4900 }),
      );

      expect(refunded.data.object).toMatchObject({ amount_refunded: 4900, refunded: true });
    });

    it('is read by the real normalizer as a partial and then a full refund', () => {
      const partial = emitter.build(
        { kind: 'REFUNDED', full: false, refundMinor: 1225 },
        charge({ refundedMinor: 1225 }),
      )[0];
      const full = emitter.build(
        { kind: 'REFUNDED', full: true, refundMinor: 3675 },
        charge({ refundedMinor: 4900 }),
      )[0];

      expect(normalizeStripeWebhook(partial.body)).toMatchObject({
        type: 'PaymentUnresolved',
        resolvesTo: 'PaymentPartiallyRefunded',
        amountMinor: 1225,
      });
      expect(normalizeStripeWebhook(full.body)).toMatchObject({
        type: 'PaymentUnresolved',
        resolvesTo: 'PaymentRefunded',
        amountMinor: 4900,
      });
    });
  });

  describe('a dispute', () => {
    it('names the PaymentIntent and the Stripe Charge and carries no customer', () => {
      const [opened] = parsed(emitter, { kind: 'DISPUTE_OPENED' }, charge({ state: 'PAID' }));

      expect(opened.type).toBe('charge.dispute.created');
      expect(opened.data.object).toMatchObject({
        payment_intent: 'pi_fake_abc',
        charge: chargeIdOf(charge()),
        status: 'needs_response',
      });
      expect(opened.data.object.customer).toBeUndefined();
    });

    it('closes a lost dispute as lost and a won one as won', () => {
      const [lost] = parsed(emitter, { kind: 'CHARGEBACK' });
      const [won] = parsed(emitter, { kind: 'DISPUTE_WON' });

      expect([lost.type, lost.data.object.status]).toEqual(['charge.dispute.closed', 'lost']);
      expect([won.type, won.data.object.status]).toEqual(['charge.dispute.closed', 'won']);
    });
  });

  it('derives the Stripe Charge id from the PaymentIntent id', () => {
    expect(chargeIdOf(charge({ paymentId: 'pi_fake_xyz' }))).toBe('ch_fake_xyz');
  });
});
