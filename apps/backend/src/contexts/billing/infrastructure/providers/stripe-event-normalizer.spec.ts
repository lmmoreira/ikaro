import { InvalidProviderWebhookError } from '../../domain/errors/billing-provider.errors';
import { normalizeStripeWebhook } from './stripe-event-normalizer';
import {
  chargeRefundedByAmountOnly,
  chargeRefundedByFlagOnly,
  chargeRefundedNoCustomer,
  chargeRefundedInFull,
  chargeRefundedPartial,
  customerUpdated,
  disputeClosedLost,
  disputeClosedWon,
  disputeCreated,
  disputeUpdated,
  invoiceFinalized,
  invoicePaid,
  invoicePaidZeroTotal,
  invoicePaymentFailed,
  invoicePaymentSucceeded,
  invoiceVoided,
  refundCreated,
} from './stripe-recorded-fixtures';

describe('normalizeStripeWebhook', () => {
  describe('the invoice', () => {
    it('reads invoice.paid as a confirmed card payment of the amount paid', () => {
      expect(normalizeStripeWebhook(invoicePaid())).toEqual({
        type: 'PaymentConfirmed',
        providerEventId: 'evt_rec_invoice_paid',
        occurredAt: new Date(1798465162 * 1000),
        providerChargeId: 'in_rec_0001',
        providerCustomerId: 'cus_rec_0001',
        chargeReference: '01a2bdf9-a849-70b1-bad0-69e2e251cd16',
        amountMinor: 4900,
        paymentMethod: 'CARD',
        receiptUrl: null,
      });
    });

    it('reads the invoice.paid of a zero-total invoice: an amount of 0 and no customer', () => {
      expect(normalizeStripeWebhook(invoicePaidZeroTotal())).toMatchObject({
        type: 'PaymentConfirmed',
        amountMinor: 0,
        providerCustomerId: null,
      });
    });

    it('reads invoice.voided as a cancellation of the amount due', () => {
      expect(normalizeStripeWebhook(invoiceVoided())).toEqual({
        type: 'PaymentCancelled',
        providerEventId: 'evt_rec_invoice_voided',
        occurredAt: new Date(1798465162 * 1000),
        providerChargeId: 'in_rec_0001',
        providerCustomerId: 'cus_rec_0001',
        chargeReference: '01a2bdf9-a849-70b1-bad0-69e2e251cd16',
        amountMinor: 4900,
      });
    });

    it('keeps a null reference when the invoice carries no chargeId metadata', () => {
      const body = JSON.parse(invoicePaid());
      body.data.object.metadata = {};

      expect(normalizeStripeWebhook(JSON.stringify(body))).toMatchObject({
        type: 'PaymentConfirmed',
        chargeReference: null,
      });
    });
  });

  describe('a refund', () => {
    it('reads a partial charge.refunded as PaymentUnresolved, partially refunded, by its cumulative amount', () => {
      expect(normalizeStripeWebhook(chargeRefundedPartial(1225))).toEqual({
        type: 'PaymentUnresolved',
        providerEventId: 'evt_rec_charge_refunded',
        occurredAt: new Date(1798465162 * 1000),
        providerPaymentId: 'pi_rec_0001',
        resolvesTo: 'PaymentPartiallyRefunded',
        amountMinor: 1225,
        providerCustomerId: 'cus_rec_0001',
      });
    });

    it('reads the second refund as a larger cumulative amount, still partial, and the last as a full refund', () => {
      const first = normalizeStripeWebhook(chargeRefundedPartial(1225, { id: 'evt_a' }));
      const second = normalizeStripeWebhook(chargeRefundedPartial(2450, { id: 'evt_b' }));
      const last = normalizeStripeWebhook(chargeRefundedInFull({ id: 'evt_c' }));

      expect(
        [first, second, last].map(
          (event) => event.type === 'PaymentUnresolved' && event.resolvesTo,
        ),
      ).toEqual(['PaymentPartiallyRefunded', 'PaymentPartiallyRefunded', 'PaymentRefunded']);
      expect(
        [first, second, last].map(
          (event) => event.type === 'PaymentUnresolved' && event.amountMinor,
        ),
      ).toEqual([1225, 2450, 4900]);
    });

    it('reads a refund that reaches the charge amount as full even when the refunded flag is absent', () => {
      expect(normalizeStripeWebhook(chargeRefundedByAmountOnly())).toMatchObject({
        type: 'PaymentUnresolved',
        resolvesTo: 'PaymentRefunded',
        amountMinor: 4900,
      });
    });

    it('reads a refund as full on the refunded flag alone, and with no customer on the charge', () => {
      expect(normalizeStripeWebhook(chargeRefundedByFlagOnly())).toMatchObject({
        type: 'PaymentUnresolved',
        resolvesTo: 'PaymentRefunded',
      });
      expect(normalizeStripeWebhook(chargeRefundedNoCustomer())).toMatchObject({
        type: 'PaymentUnresolved',
        resolvesTo: 'PaymentPartiallyRefunded',
        providerPaymentId: 'pi_rec_0001',
        providerCustomerId: null,
      });
    });

    it.each(['refund.updated', 'refund.failed'])('ignores %s like refund.created', (type) => {
      const body = JSON.parse(refundCreated());
      body.type = type;

      expect(normalizeStripeWebhook(JSON.stringify(body))).toMatchObject({
        type: 'Ignored',
        providerEventName: type,
      });
    });

    it('ignores refund.created: its amount is that refund only and cannot tell partial from full', () => {
      expect(normalizeStripeWebhook(refundCreated())).toEqual({
        type: 'Ignored',
        providerEventId: 'evt_rec_refund_created',
        occurredAt: new Date(1798465162 * 1000),
        providerEventName: 'refund.created',
      });
    });
  });

  describe('a dispute', () => {
    it.each([
      ['charge.dispute.created', disputeCreated],
      ['charge.dispute.updated', disputeUpdated],
    ])('reads %s as an opened dispute on the payment, with no customer', (_name, body) => {
      expect(normalizeStripeWebhook(body())).toMatchObject({
        type: 'PaymentUnresolved',
        providerPaymentId: 'pi_rec_0001',
        resolvesTo: 'PaymentDisputeOpened',
        amountMinor: 4900,
        providerCustomerId: null,
      });
    });

    it('reads a lost dispute as a chargeback', () => {
      expect(normalizeStripeWebhook(disputeClosedLost())).toMatchObject({
        type: 'PaymentUnresolved',
        resolvesTo: 'PaymentChargeback',
        providerPaymentId: 'pi_rec_0001',
        providerCustomerId: null,
      });
    });

    it('ignores a won dispute: the charge stays paid, and the reason names the status', () => {
      expect(normalizeStripeWebhook(disputeClosedWon())).toMatchObject({
        type: 'Ignored',
        providerEventName: 'charge.dispute.closed:won',
      });
    });
  });

  describe('an event with no Ikaro fact', () => {
    it.each([
      ['invoice.payment_succeeded', invoicePaymentSucceeded],
      ['invoice.finalized', invoiceFinalized],
      ['invoice.payment_failed', invoicePaymentFailed],
      ['customer.updated', customerUpdated],
    ])("ignores %s with Stripe's own event name", (name, body) => {
      expect(normalizeStripeWebhook(body())).toMatchObject({
        type: 'Ignored',
        providerEventName: name,
      });
    });
  });

  it.each([
    'invoice.created',
    'invoice.updated',
    'invoice.sent',
    'invoice.deleted',
    'invoice.marked_uncollectible',
    'invoice.payment_action_required',
    'invoice.overdue',
    'invoice.finalization_failed',
    'charge.succeeded',
  ])('ignores the probed event %s with its own name', (type) => {
    const body = JSON.parse(invoiceFinalized());
    body.type = type;

    expect(normalizeStripeWebhook(JSON.stringify(body))).toMatchObject({
      type: 'Ignored',
      providerEventName: type,
    });
  });

  it('reads the same body to the same event every time', () => {
    const body = chargeRefundedPartial();

    expect(normalizeStripeWebhook(body)).toEqual(normalizeStripeWebhook(body));
  });

  describe('a body it cannot read', () => {
    it.each([
      ['not JSON', 'not json'],
      ['not an object', '[]'],
      [
        'an event with no id',
        JSON.stringify({ type: 'invoice.paid', created: 1, data: { object: {} } }),
      ],
      ['an event with no type', JSON.stringify({ id: 'evt_1', created: 1, data: { object: {} } })],
      [
        'an event with no created time',
        JSON.stringify({ id: 'evt_1', type: 'invoice.paid', data: { object: {} } }),
      ],
      [
        'an event with no data.object',
        JSON.stringify({ id: 'evt_1', type: 'invoice.paid', created: 1, data: {} }),
      ],
    ])('refuses %s as an invalid webhook', (_name, body) => {
      expect(() => normalizeStripeWebhook(body)).toThrow(InvalidProviderWebhookError);
    });

    it.each([
      ['an invoice.paid with no invoice id', 'invoice.paid', { amount_paid: 4900 }],
      ['an invoice.paid with a negative amount', 'invoice.paid', { id: 'in_1', amount_paid: -1 }],
      [
        'a charge.refunded with no payment intent',
        'charge.refunded',
        { amount_refunded: 100, amount: 4900 },
      ],
      ['a dispute with no amount', 'charge.dispute.created', { payment_intent: 'pi_1' }],
    ])('refuses %s', (_name, type, object) => {
      const body = JSON.stringify({ id: 'evt_1', type, created: 1, data: { object } });

      expect(() => normalizeStripeWebhook(body)).toThrow(InvalidProviderWebhookError);
    });
  });
});
