import { InvalidProviderWebhookError } from '../../domain/errors/billing-provider.errors';
import type {
  NormalizedProviderEvent,
  UnresolvedPaymentOutcome,
} from '../../domain/provider-events';

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseBody(rawBody: string): JsonRecord {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new InvalidProviderWebhookError('the body is not JSON');
  }
  if (!isRecord(parsed)) throw new InvalidProviderWebhookError('the body is not an object');
  return parsed;
}

function requireString(source: JsonRecord, field: string): string {
  const value = source[field];
  if (typeof value !== 'string' || value === '') {
    throw new InvalidProviderWebhookError(`"${field}" is missing`);
  }
  return value;
}

function optionalString(source: JsonRecord, field: string): string | null {
  const value = source[field];
  return typeof value === 'string' && value !== '' ? value : null;
}

/** Stripe's amounts are already minor units (cents): an integer, `0` included (a zero-total invoice). */
function requireAmountMinor(source: JsonRecord, field: string): number {
  const value = source[field];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new InvalidProviderWebhookError(`"${field}" is missing`);
  }
  return value;
}

function requireOccurredAt(body: JsonRecord): Date {
  const created = body['created'];
  if (typeof created !== 'number' || !Number.isFinite(created)) {
    throw new InvalidProviderWebhookError('"created" is missing');
  }
  return new Date(created * 1000);
}

/** Our charge id, which the adapter writes into the invoice's metadata when it creates it (S05). */
function chargeReferenceOf(object: JsonRecord): string | null {
  const metadata = object['metadata'];
  return isRecord(metadata) ? optionalString(metadata, 'chargeId') : null;
}

interface Base {
  readonly providerEventId: string;
  readonly occurredAt: Date;
}

function ignored(base: Base, providerEventName: string): NormalizedProviderEvent {
  return { type: 'Ignored', ...base, providerEventName };
}

function invoiceEvent(
  type: 'PaymentConfirmed' | 'PaymentCancelled',
  base: Base,
  invoice: JsonRecord,
  amountField: string,
): NormalizedProviderEvent {
  const charge = {
    ...base,
    providerChargeId: requireString(invoice, 'id'),
    providerCustomerId: optionalString(invoice, 'customer'),
    chargeReference: chargeReferenceOf(invoice),
    amountMinor: requireAmountMinor(invoice, amountField),
  };
  // M28 offers a card only (`payment_method_types=['card']`, docs/STRIPE_PROVIDER.md § 1 (item 4)); the
  // receipt comes from the authoritative re-read, never from the webhook.
  return type === 'PaymentConfirmed'
    ? { ...charge, type, paymentMethod: 'CARD', receiptUrl: null }
    : { ...charge, type };
}

function unresolved(
  base: Base,
  resolvesTo: UnresolvedPaymentOutcome,
  object: JsonRecord,
  amountField: string,
): NormalizedProviderEvent {
  return {
    type: 'PaymentUnresolved',
    ...base,
    providerPaymentId: requireString(object, 'payment_intent'),
    resolvesTo,
    amountMinor: requireAmountMinor(object, amountField),
    providerCustomerId: optionalString(object, 'customer'),
  };
}

/**
 * `charge.refunded` is the one event that decides a refund: it carries the cumulative
 * `amount_refunded` and `refunded` (true once the whole charge is refunded), while a `refund.*`
 * event carries only that refund's own amount and cannot tell a partial from a full one.
 */
function refundOutcome(charge: JsonRecord): UnresolvedPaymentOutcome {
  const refundedInFull =
    charge['refunded'] === true ||
    (typeof charge['amount'] === 'number' &&
      typeof charge['amount_refunded'] === 'number' &&
      charge['amount_refunded'] >= charge['amount']);
  return refundedInFull ? 'PaymentRefunded' : 'PaymentPartiallyRefunded';
}

function disputeClosed(
  base: Base,
  dispute: JsonRecord,
  eventName: string,
): NormalizedProviderEvent {
  const status = dispute['status'];
  // Only a lost dispute reverses the payment; a won one leaves the charge as it was (§ 1 (item 10)).
  return status === 'lost'
    ? unresolved(base, 'PaymentChargeback', dispute, 'amount')
    : ignored(base, `${eventName}:${typeof status === 'string' ? status : 'unknown'}`);
}

/**
 * Pure: the same body always yields the same event and `providerEventId`. The BFF has already
 * verified the signature; de-duplication is the inbox's. The dispositions are those of
 * docs/STRIPE_PROVIDER.md § 2 (Event dispositions): an event not listed there, and every event
 * with no Ikaro fact (`invoice.payment_succeeded`, `invoice.payment_failed`, `refund.*`, ...), is
 * `Ignored` with Stripe's own name. A refund or dispute names only a PaymentIntent, so it is a
 * `PaymentUnresolved`: the processor resolves the charge through the port (M28-S06).
 */
export function normalizeStripeWebhook(rawBody: string): NormalizedProviderEvent {
  const body = parseBody(rawBody);
  const base: Base = {
    providerEventId: requireString(body, 'id'),
    occurredAt: requireOccurredAt(body),
  };
  const eventName = requireString(body, 'type');
  const data = body['data'];
  const object = isRecord(data) ? data['object'] : undefined;
  if (!isRecord(object)) throw new InvalidProviderWebhookError('"data.object" is missing');
  switch (eventName) {
    case 'invoice.paid':
      return invoiceEvent('PaymentConfirmed', base, object, 'amount_paid');
    case 'invoice.voided':
      return invoiceEvent('PaymentCancelled', base, object, 'amount_due');
    case 'charge.refunded':
      return unresolved(base, refundOutcome(object), object, 'amount_refunded');
    case 'charge.dispute.created':
    case 'charge.dispute.updated':
      return unresolved(base, 'PaymentDisputeOpened', object, 'amount');
    case 'charge.dispute.closed':
      return disputeClosed(base, object, eventName);
    default:
      return ignored(base, eventName);
  }
}
