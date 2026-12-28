import type { NormalizedChargeState, PaymentMethod } from '../../domain/provider-events';

/** The fake's own bookkeeping for one charge; nothing outside the fake reads it. */
export interface FakeCharge {
  readonly id: string;
  /**
   * What a payment event names: the provider's own payment id, which is not the charge's (a Stripe
   * PaymentIntent next to its invoice). A provider whose events name the charge itself (Asaas)
   * keeps the charge id here and never looks a payment up.
   */
  readonly paymentId: string;
  readonly customerId: string;
  readonly externalReference: string;
  readonly amountMinor: number;
  readonly dueDate: string;
  readonly paymentUrl: string;
  state: NormalizedChargeState;
  paymentMethod: PaymentMethod | null;
  paidAt: Date | null;
  /** A dispute is open on a charge that is still `PAID`. */
  disputeOpen: boolean;
  /** The cumulative refunded amount, in minor units (a provider reports it on every refund event). */
  refundedMinor: number;
}

export function receiptUrlOf(charge: FakeCharge): string | null {
  return charge.paidAt ? `${charge.paymentUrl}/receipt` : null;
}

/**
 * What happened to a charge, in no provider's words: a flavour's emitter turns it into the webhooks
 * its provider would send. `full` and `refundMinor` describe a refund, which is always cumulative.
 */
export type FakeChargeEvent =
  | { readonly kind: 'CREATED' }
  | { readonly kind: 'PAID'; readonly method: PaymentMethod }
  | { readonly kind: 'CARD_SETTLED' }
  | { readonly kind: 'OVERDUE' }
  | { readonly kind: 'CANCELED' }
  | { readonly kind: 'REFUNDED'; readonly full: boolean; readonly refundMinor: number }
  | { readonly kind: 'DISPUTE_OPENED' }
  | { readonly kind: 'CHARGEBACK' }
  | { readonly kind: 'DISPUTE_WON' }
  | { readonly kind: 'PAYMENT_FAILED' };

/** Builds the webhooks of one provider for an event of a charge. */
export interface FakeWebhookEmitter {
  /** Whether the provider has such an event at all (Stripe has no overdue event, Asaas no won dispute). */
  supports(kind: FakeChargeEvent['kind']): boolean;
  build(event: FakeChargeEvent, charge: FakeCharge): FakeWebhookDelivery[];
}

/** One webhook the fake would POST to the app: the raw body plus the headers its provider sends (Asaas's token header, or Stripe's content type and user agent). */
export interface FakeWebhookDelivery {
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
  /** How long a real transport should wait before delivering it; the fake never sleeps. */
  readonly delayMs: number;
}

/** How a batch of queued deliveries misbehaves, as a real at-least-once webhook can. */
export interface DeliveryOptions {
  /** Deliver every webhook twice, with the same event id. */
  readonly duplicate?: boolean;
  /** Deliver in the reverse of the order they were produced in. */
  readonly reverse?: boolean;
  /** Hold every delivery back by this many milliseconds. */
  readonly delayMs?: number;
}

/** `optionsFrom` leaves the first deliveries as they are: only the ones from that index on misbehave. */
export function applyDeliveryOptions(
  deliveries: readonly FakeWebhookDelivery[],
  options: DeliveryOptions,
  optionsFrom = 0,
): FakeWebhookDelivery[] {
  const tail = deliveries.slice(optionsFrom);
  const ordered = options.reverse ? [...tail].reverse() : [...tail];
  const delayed = ordered.map((delivery) => ({ ...delivery, delayMs: options.delayMs ?? 0 }));
  const misbehaving = options.duplicate
    ? delayed.flatMap((delivery) => [delivery, { ...delivery }])
    : delayed;
  return [...deliveries.slice(0, optionsFrom), ...misbehaving];
}
