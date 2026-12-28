import { createHash, randomUUID } from 'node:crypto';
import type { IClock } from '../../../../shared/ports/clock.port';
import type {
  FakeCharge,
  FakeChargeEvent,
  FakeWebhookDelivery,
  FakeWebhookEmitter,
} from './fake-billing.types';

/** Stripe's API version of the probe (docs/STRIPE_PROVIDER.md § 1 (item 7)): the shape the bodies below follow. */
export const FAKE_STRIPE_API_VERSION = '2026-12-16.endive';

type JsonRecord = Record<string, unknown>;

/**
 * The Stripe webhooks the USD fake hands out. The bodies have the shape the test-mode probe
 * recorded (docs/STRIPE_PROVIDER.md appendix): an invoice event carries the invoice and our charge
 * id in `metadata.chargeId`, a refund names the PaymentIntent and the customer, and a dispute names
 * the PaymentIntent only, with no customer. The signature is not played: the BFF verifies it, the
 * fake hands out the bodies. Event ids are unique per event and per instance (a salt), so a restarted
 * process never reissues an id the inbox already holds.
 */
export class FakeStripeWebhookEmitter implements FakeWebhookEmitter {
  private sequence = 0;
  private readonly salt = randomUUID();

  constructor(private readonly clock: IClock) {}

  supports(kind: FakeChargeEvent['kind']): boolean {
    // Stripe has no card settlement delay and no overdue event (docs/STRIPE_PROVIDER.md § 1 (item 8)).
    return kind !== 'CARD_SETTLED' && kind !== 'OVERDUE';
  }

  build(event: FakeChargeEvent, charge: FakeCharge): FakeWebhookDelivery[] {
    switch (event.kind) {
      case 'CREATED':
        return [
          this.invoiceEvent('invoice.created', charge, 'draft'),
          this.invoiceEvent('invoice.finalized', charge, 'open'),
        ];
      case 'PAID':
        return [
          this.deliver('charge.succeeded', this.chargeObject(charge)),
          this.invoiceEvent('invoice.paid', charge, 'paid'),
          this.invoiceEvent('invoice.payment_succeeded', charge, 'paid'),
        ];
      case 'CANCELED':
        return [this.invoiceEvent('invoice.voided', charge, 'void')];
      case 'PAYMENT_FAILED':
        return [this.invoiceEvent('invoice.payment_failed', charge, 'open')];
      case 'REFUNDED':
        return [
          this.deliver('charge.refunded', this.chargeObject(charge)),
          this.deliver('refund.created', this.refundObject(charge, event.refundMinor)),
        ];
      case 'DISPUTE_OPENED':
        return [
          this.deliver('charge.dispute.created', this.disputeObject(charge, 'needs_response')),
        ];
      case 'CHARGEBACK':
        return [this.deliver('charge.dispute.closed', this.disputeObject(charge, 'lost'))];
      case 'DISPUTE_WON':
        return [this.deliver('charge.dispute.closed', this.disputeObject(charge, 'won'))];
      case 'CARD_SETTLED':
      case 'OVERDUE':
        throw new Error(`Stripe has no ${event.kind} event: the caller checks \`supports\` first`);
    }
  }

  private invoiceEvent(eventName: string, charge: FakeCharge, status: string): FakeWebhookDelivery {
    const paid = status === 'paid';
    return this.deliver(eventName, {
      id: charge.id,
      object: 'invoice',
      status,
      collection_method: 'send_invoice',
      currency: 'usd',
      amount_due: paid ? 0 : charge.amountMinor,
      amount_paid: paid ? charge.amountMinor : 0,
      total: charge.amountMinor,
      subtotal: charge.amountMinor,
      customer: charge.customerId,
      metadata: { chargeId: charge.externalReference },
    });
  }

  /** The Charge object: `amount_refunded` is cumulative and `refunded` is true once all of it is back (§ 1 (item 17)). */
  private chargeObject(charge: FakeCharge): JsonRecord {
    return {
      id: chargeIdOf(charge),
      object: 'charge',
      payment_intent: charge.paymentId,
      customer: charge.customerId,
      metadata: {},
      amount: charge.amountMinor,
      amount_refunded: charge.refundedMinor,
      refunded: charge.refundedMinor >= charge.amountMinor,
      currency: 'usd',
    };
  }

  /** A refund carries only its own amount: it cannot tell a partial refund from a full one. */
  private refundObject(charge: FakeCharge, refundMinor: number): JsonRecord {
    const seed = `refund:${charge.id}:${charge.refundedMinor}`;
    return {
      id: `re_${this.idPart(seed)}`,
      object: 'refund',
      charge: chargeIdOf(charge),
      payment_intent: charge.paymentId,
      amount: refundMinor,
      status: 'succeeded',
      metadata: {},
    };
  }

  /** A dispute names the charge and the PaymentIntent, never the customer (§ 1 (item 5)). */
  private disputeObject(charge: FakeCharge, status: string): JsonRecord {
    const seed = `dispute:${charge.id}`;
    return {
      id: `du_${this.idPart(seed)}`,
      object: 'dispute',
      status,
      amount: charge.amountMinor,
      charge: chargeIdOf(charge),
      payment_intent: charge.paymentId,
      currency: 'usd',
      reason: 'fraudulent',
    };
  }

  private deliver(eventName: string, object: JsonRecord): FakeWebhookDelivery {
    this.sequence += 1;
    const seed = `event:${this.sequence}`;
    const body = {
      id: `evt_${this.idPart(seed)}`,
      object: 'event',
      type: eventName,
      api_version: FAKE_STRIPE_API_VERSION,
      created: Math.floor(this.clock.now().getTime() / 1000),
      data: { object },
    };
    return {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'user-agent': 'Stripe/1.0 (+https://stripe.com/docs/webhooks)',
      },
      delayMs: 0,
    };
  }

  private idPart(seed: string): string {
    return createHash('sha256').update(`${this.salt}:${seed}`).digest('hex').slice(0, 24);
  }
}

/** The Stripe Charge id of a payment: derived from the PaymentIntent id, which is `pi_` + the same body. */
export function chargeIdOf(charge: FakeCharge): string {
  return `ch_${charge.paymentId.replace(/^pi_/, '')}`;
}
