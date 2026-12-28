import type { AutoBilling } from './billing-account.aggregate';

/** The value set of `billing.charges.method` (docs/DATABASE_SCHEMA.md); a provider's own name for a method is translated by its adapter. */
export type PaymentMethod = 'PIX' | 'BOLETO' | 'CARD';

/** What `startAutoBilling` can switch on: every `billing_accounts.auto_billing` value except `NONE`. */
export type AutoBillingMode = Exclude<AutoBilling, 'NONE'>;

interface ProviderEventBase {
  /** The provider's own event id: the dedupe key of the M26 inbox. The same raw body always yields the same one. */
  readonly providerEventId: string;
  readonly occurredAt: Date;
}

/** The charge events a `PaymentUnresolved` becomes once its charge is resolved. */
export type UnresolvedPaymentOutcome =
  'PaymentRefunded' | 'PaymentPartiallyRefunded' | 'PaymentDisputeOpened' | 'PaymentChargeback';

interface ProviderChargeEventBase extends ProviderEventBase {
  readonly providerChargeId: string;
  readonly providerCustomerId: string | null;
  /** Our charge id, sent to the provider as the charge's external reference. */
  readonly chargeReference: string | null;
  readonly amountMinor: number;
}

/**
 * Ikaro's own webhook vocabulary. Every adapter translates its provider's body into one of these
 * once, at the edge; nothing past `parseWebhook` sees a provider type.
 */
export type NormalizedProviderEvent =
  | (ProviderChargeEventBase & {
      readonly type: 'PaymentConfirmed';
      readonly paymentMethod: PaymentMethod | null;
      readonly receiptUrl: string | null;
    })
  | (ProviderChargeEventBase & { readonly type: 'PaymentOverdue' })
  | (ProviderChargeEventBase & { readonly type: 'PaymentCancelled' })
  | (ProviderChargeEventBase & { readonly type: 'PaymentRefunded' })
  | (ProviderChargeEventBase & { readonly type: 'PaymentPartiallyRefunded' })
  // A dispute the provider has only *opened*: access never changes, it is logged (UC-114 A5).
  | (ProviderChargeEventBase & { readonly type: 'PaymentDisputeOpened' })
  // A dispute the provider *decided against* the merchant. No Asaas event is verified for it yet
  // (docs/ASAAS_PROVIDER.md A11 / G5), so only the fake produces it until the real event is observed.
  | (ProviderChargeEventBase & { readonly type: 'PaymentChargeback' })
  // A refund or dispute the provider reports against its own payment id only (a Stripe PaymentIntent),
  // never against our charge: `resolvesTo` is the charge event it becomes once the processor has
  // resolved the charge through `findChargeByPayment`. It is not a `ChargeEvent`: no field here can
  // be used to find a local charge.
  | (ProviderEventBase & {
      readonly type: 'PaymentUnresolved';
      readonly providerPaymentId: string;
      readonly resolvesTo: UnresolvedPaymentOutcome;
      readonly amountMinor: number;
      readonly providerCustomerId: string | null;
    })
  | (ProviderEventBase & {
      readonly type: 'AutoBillingAuthorized' | 'AutoBillingRevoked';
      readonly providerCustomerId: string;
    })
  | (ProviderEventBase & { readonly type: 'Ignored'; readonly providerEventName: string });

export type NormalizedProviderEventType = NormalizedProviderEvent['type'];

/**
 * What the provider says about a charge. The values that exist in `billing.charges.status` use its
 * spelling (`CANCELED`, docs/DATABASE_SCHEMA.md); `PARTIALLY_REFUNDED` is an observation only, a
 * partial refund does not change the charge's own status.
 */
export type NormalizedChargeState =
  'PENDING' | 'PAID' | 'OVERDUE' | 'CANCELED' | 'REFUNDED' | 'PARTIALLY_REFUNDED' | 'CHARGEBACK';

/** The re-read of a charge: the webhook is a hint, this is the truth. */
export interface NormalizedChargeStatus {
  readonly providerChargeId: string;
  readonly state: NormalizedChargeState;
  readonly paymentMethod: PaymentMethod | null;
  readonly paidAt: Date | null;
  readonly receiptUrl: string | null;
  /** What the provider charged, in minor units: the truth the webhook's own amount is checked against. */
  readonly amountMinor: number;
  /** A dispute is open on a charge that is still `PAID`: never a reason to change access. */
  readonly disputeOpen: boolean;
  /**
   * Our charge id as the provider stored it when the charge was created: the authoritative binding
   * of a provider charge to a local one. A webhook's own copy of it is the caller's word; this one
   * comes from the re-read.
   */
  readonly externalReference: string | null;
}

export interface ProviderAccountHealth {
  readonly webhookStatus: 'OK' | 'PAUSED' | 'UNKNOWN';
  readonly queuePaused: boolean;
}
