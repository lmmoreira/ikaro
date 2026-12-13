import { createHash } from 'node:crypto';

import type { ProviderCustomerIdentity } from '../../application/ports/billing-provider.port';
import { ProviderRequestError } from '../../domain/errors/billing-provider.errors';
import type {
  NormalizedChargeState,
  NormalizedChargeStatus,
  PaymentMethod,
} from '../../domain/provider-events';

export type JsonRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Asaas refuses an `Idempotency-Key` over 48 characters (400 `invalid_idempotency_key`) while a reference may run to 100: a longer one is hashed, so a retry still sends the same key. */
const IDEMPOTENCY_KEY_MAX = 48;

export function idempotencyKeyOf(reference: string): string {
  if (reference.length <= IDEMPOTENCY_KEY_MAX) return reference;
  return createHash('sha256').update(reference).digest('hex').slice(0, IDEMPOTENCY_KEY_MAX);
}

function stringOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** Money crosses the seam as integer minor units and Asaas speaks decimal reais: rounded, never truncated (19.99 * 100 is 1998.9999999999998). */
export function minorToDecimal(amountMinor: number): number {
  return Math.round(amountMinor) / 100;
}

export function decimalToMinor(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ProviderRequestError('UNAVAILABLE');
  }
  return Math.round(value * 100);
}

interface StatusRule {
  readonly state: NormalizedChargeState;
  readonly disputeOpen?: boolean;
}

// The status table (docs/ASAAS_PROVIDER.md § 2.2 and G16). The sandbox reached only PENDING,
// RECEIVED, the card CONFIRMED and REFUNDED; the rest is the documentation's. A refund in progress
// stays PAID, a dispute opened stays PAID with `disputeOpen`, and the two statuses that "change
// nothing" keep the state the charge already had: DUNNING_REQUESTED only follows an overdue
// payment, AWAITING_RISK_ANALYSIS only precedes a card's first confirmation. CHARGEBACK and
// PARTIALLY_REFUNDED are never returned: no sandbox run produced either (G5, G8).
const STATUS_RULES: Readonly<Record<string, StatusRule>> = {
  PENDING: { state: 'PENDING' },
  AWAITING_RISK_ANALYSIS: { state: 'PENDING' },
  OVERDUE: { state: 'OVERDUE' },
  DUNNING_REQUESTED: { state: 'OVERDUE' },
  CONFIRMED: { state: 'PAID' },
  RECEIVED: { state: 'PAID' },
  RECEIVED_IN_CASH: { state: 'PAID' },
  REFUND_REQUESTED: { state: 'PAID' },
  REFUND_IN_PROGRESS: { state: 'PAID' },
  REFUNDED: { state: 'REFUNDED' },
  CHARGEBACK_REQUESTED: { state: 'PAID', disputeOpen: true },
  CHARGEBACK_DISPUTE: { state: 'PAID', disputeOpen: true },
  AWAITING_CHARGEBACK_REVERSAL: { state: 'PAID', disputeOpen: true },
};

// Asaas names a card payment CREDIT_CARD; a charge nobody has paid yet is UNDEFINED and has no method.
const METHOD_BY_BILLING_TYPE: Readonly<Record<string, PaymentMethod>> = {
  PIX: 'PIX',
  BOLETO: 'BOLETO',
  CREDIT_CARD: 'CARD',
};

const PAID_STATES: ReadonlySet<NormalizedChargeState> = new Set(['PAID', 'REFUNDED']);

/**
 * One Asaas payment as the port's `NormalizedChargeStatus`. `paidAt` is always `null`: Asaas gives a
 * calendar date, not an instant, and a midnight standing in for one would put every payment up to a
 * day in the past in the paid-lag KPI; the callers already fall back to the webhook's own `dateCreated`
 * or their clock. A status this table does not know is an error, never a quiet `PENDING`.
 */
export function chargeStatusOf(payment: unknown): NormalizedChargeStatus {
  if (!isRecord(payment)) throw new ProviderRequestError('UNAVAILABLE');
  const id = stringOf(payment['id']);
  const status = stringOf(payment['status']);
  if (id === null || status === null) throw new ProviderRequestError('UNAVAILABLE');
  const deleted = payment['deleted'] === true;
  const rule = STATUS_RULES[status];
  if (!deleted && rule === undefined) throw new ProviderRequestError('UNAVAILABLE');
  const state: NormalizedChargeState = deleted ? 'CANCELED' : rule.state;
  const billingType = stringOf(payment['billingType']);
  const method = billingType === null ? null : (METHOD_BY_BILLING_TYPE[billingType] ?? null);
  return {
    providerChargeId: id,
    state,
    paymentMethod: PAID_STATES.has(state) ? method : null,
    paidAt: null,
    receiptUrl: PAID_STATES.has(state)
      ? (stringOf(payment['transactionReceiptUrl']) ?? stringOf(payment['invoiceUrl']))
      : null,
    amountMinor: decimalToMinor(payment['value']),
    disputeOpen: !deleted && rule.disputeOpen === true,
    externalReference: stringOf(payment['externalReference']),
  };
}

export function invoiceUrlOf(payment: unknown): string {
  const url = isRecord(payment) ? stringOf(payment['invoiceUrl']) : null;
  if (url === null) throw new ProviderRequestError('UNAVAILABLE');
  return url;
}

export function isDeleted(payment: unknown): boolean {
  return isRecord(payment) && payment['deleted'] === true;
}

export function paymentStatusName(payment: unknown): string | null {
  return isRecord(payment) ? stringOf(payment['status']) : null;
}

const onlyDigits = (value: string): string => value.replaceAll(/\D/g, '');

// A CNPJ may carry letters (the alphanumeric format, G17): only the punctuation goes, the letters stay.
const taxIdOf = (value: string): string => value.replaceAll(/[^0-9A-Za-z]/g, '').toUpperCase();

/**
 * The body of `POST` / `PUT /customers`. `notificationDisabled` keeps Asaas from mailing the payer
 * (Ikaro sends its own receipt); `externalReference` is our tenant id, the lookup key (not unique at
 * Asaas, A23). The city and the state are not sent: Asaas derives both from the postal code.
 */
export function customerBodyOf(tenantId: string, identity: ProviderCustomerIdentity): JsonRecord {
  const { address } = identity;
  return {
    name: identity.name,
    ...(identity.taxId === null ? {} : { cpfCnpj: taxIdOf(identity.taxId) }),
    ...(identity.email === null ? {} : { email: identity.email }),
    ...(address === null
      ? {}
      : {
          address: address.street,
          addressNumber: address.number,
          complement: address.complement ?? null,
          province: address.neighborhood ?? null,
          postalCode: onlyDigits(address.postalCode),
        }),
    externalReference: tenantId,
    notificationDisabled: true,
  };
}

const COMPARED_FIELDS = [
  'name',
  'cpfCnpj',
  'email',
  'address',
  'addressNumber',
  'complement',
  'province',
  'postalCode',
  'notificationDisabled',
] as const;

function comparable(value: unknown): unknown {
  return value === undefined || value === '' ? null : value;
}

/** Whether the stored customer already holds every field the body sets: an unchanged identity costs no `PUT`. */
export function customerIsCurrent(existing: unknown, body: JsonRecord): boolean {
  if (!isRecord(existing)) return false;
  return COMPARED_FIELDS.every((field) => {
    if (!(field in body)) return true;
    return comparable(existing[field]) === comparable(body[field]);
  });
}

export interface AsaasApiError {
  readonly code: string;
  readonly description: string;
}

/** The first error of an Asaas 4xx body (`{ errors: [{ code, description }] }`); `null` for an empty or foreign body. */
export function firstApiError(body: unknown): AsaasApiError | null {
  if (!isRecord(body) || !Array.isArray(body['errors'])) return null;
  const [first] = body['errors'] as unknown[];
  if (!isRecord(first)) return null;
  const code = stringOf(first['code']);
  return code === null ? null : { code, description: stringOf(first['description']) ?? '' };
}

/** The list answer of a `GET` (`{ data: [...], hasMore }`), as plain records. */
export function listOf(body: unknown): { items: JsonRecord[]; hasMore: boolean } {
  if (!isRecord(body) || !Array.isArray(body['data']))
    throw new ProviderRequestError('UNAVAILABLE');
  return {
    items: (body['data'] as unknown[]).filter(isRecord),
    hasMore: body['hasMore'] === true,
  };
}

export function idOf(record: unknown): string {
  const id = isRecord(record) ? stringOf(record['id']) : null;
  if (id === null) throw new ProviderRequestError('UNAVAILABLE');
  return id;
}

/** Oldest first, then by id: every caller that picks "the" customer of a reference picks the same one. */
export function oldestFirst(records: readonly JsonRecord[]): JsonRecord[] {
  return [...records].sort((a, b) => {
    const byDate = (stringOf(a['dateCreated']) ?? '').localeCompare(
      stringOf(b['dateCreated']) ?? '',
    );
    return byDate === 0 ? (stringOf(a['id']) ?? '').localeCompare(stringOf(b['id']) ?? '') : byDate;
  });
}
