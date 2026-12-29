import type { FeatureKey } from '@ikaro/validation';
import type { ChargeKind, ChargeStatus } from '../../domain/charge.types';
import type { FeatureTier } from '../../domain/feature-price.aggregate';
import type { PaymentMethod } from '../../domain/provider-events';
import type {
  PlanReadOnlyReason,
  SelectionChangeKind,
  SubscriptionStatus,
  SuspensionReason,
} from '../../domain/subscription.types';

// The billing use cases' own result shapes. The backend never takes a response type from
// @ikaro/types (that is the BFF -> web contract); the BFF validates and maps these.
// The `...At` instants are ISO-8601 UTC strings; due and issue dates are calendar days.

export interface Pagination {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
  nextOffset?: number;
}

/** `unitPriceMinor` is `null` only when no price version is in force for the item (a logged data gap). */
export interface BillingSummaryItem {
  featureKey: FeatureKey;
  tier: FeatureTier;
  unitPriceMinor: number | null;
}

/** The open `PERIOD` charge, or while `SUSPENDED` the open `RECOVERY` one. Never carries the URL. */
export interface BillingOpenCharge {
  id: string;
  kind: ChargeKind;
  dueDate: string;
  subtotalMinor: number;
  taxMinor: number;
  amountMinor: number;
  status: ChargeStatus;
  hasPaymentLink: boolean;
  paymentLinkExpiresAt: string | null;
}

export interface BillingUpcomingPriceChange {
  featureKey: FeatureKey;
  tier: FeatureTier;
  currentAmountMinor: number;
  newAmountMinor: number;
  effectiveFrom: string;
}

/** A tenant with no subscription row yet (UC-117 A9): nothing else is known. */
export interface BillingProvisioningResult {
  provisioning: true;
}

/**
 * Formats (UC-117): every `…At` instant below (`trialEndsAt`, `pastDueSince`, `suspendsAt`,
 * `cancelAt`, `purgeAt`, `suspendedAt`, `cancelEffectiveAt`) is an ISO-8601 UTC string the page
 * formats in `timezone`; `nextDueDate`, `planConfirmationFallbackAt` and `nextInvoiceIssuesAt` are
 * calendar days (`YYYY-MM-DD`) that are never parsed as UTC instants.
 */
export interface BillingSummaryReadyResult {
  provisioning: false;
  status: SubscriptionStatus;
  exempt: boolean;
  suspensionReason: SuspensionReason | null;
  currency: string;
  countryCode: string;
  timezone: string;
  cycle: 'MONTHLY';
  nextCycle: null;
  nextCycleFrom: null;
  trialEndsAt: string | null;
  nextDueDate: string | null;
  pastDueSince: string | null;
  suspendsAt: string | null;
  cancelAt: string | null;
  purgeAt: string | null;
  /** When the subscription was suspended (or cancelled, for `CANCELED`); non-null exactly when `purgeAt` is. */
  suspendedAt: string | null;
  /** Whether the tenant ever paid: the retention sentence says 180 days if so, 90 if not (it survives an exemption cycle). */
  hasEverPaid: boolean;
  /**
   * The earliest day the issue job generates the next invoice (its due date minus the issue lead).
   * `null` while an invoice is open, when a cancel is scheduled, for an unconfirmed trial plan, a
   * trial whose first invoice is paid, `PAST_DUE`, `SUSPENDED` and exempt, and once that day is today
   * or past. The job runs once a day at 04:30 UTC: exact for UTC−3, possibly a day later for UTC−8.
   */
  nextInvoiceIssuesAt: string | null;
  /** Whether a cancel is possible now (not exempt, not `SUSPENDED`, none already scheduled). */
  canCancel: boolean;
  /**
   * When a cancel made now takes effect (the end of the last paid period), the date `POST
   * /billing/cancel` then schedules. `null`: the cancel would be immediate (while `canCancel`), or
   * none is possible (`canCancel` false). The POST outcome stays authoritative if the state changes.
   */
  cancelEffectiveAt: string | null;
  planConfirmationRequired: boolean;
  planConfirmationFallbackAt: string | null;
  /** UC-141: the manager may discard this never-paid tenant now; computed by the backend, only forwarded. */
  canDiscard: boolean;
  firstChargePaid: boolean;
  addressRequired: boolean;
  items: BillingSummaryItem[];
  totalMinor: number | null;
  openCharge: BillingOpenCharge | null;
  autoBilling: { mode: 'NONE'; status: 'INACTIVE'; label: null };
  paymentConfirmationPending: boolean;
  upcomingPriceChanges: BillingUpcomingPriceChange[];
}

/** `GET /v1/billing/summary`: discriminated on `provisioning`. */
export type BillingSummaryResult = BillingProvisioningResult | BillingSummaryReadyResult;

/** An announced future price of a tier (UC-136 price-change note); amounts are minor units. */
export interface BillingPlanUpcomingPrice {
  amountMinor: number;
  effectiveFrom: string;
}

/** `unitPriceMinor` is `null` and `available` `false` when no selectable price is in force (UC-136 A6). */
export interface BillingPlanTier {
  tier: FeatureTier;
  unitPriceMinor: number | null;
  available: boolean;
  upcoming?: BillingPlanUpcomingPrice;
}

export interface BillingPlanFeature {
  featureKey: FeatureKey;
  /** Direct requirements: the features that must be in the plan for this one to be selected. */
  requires: FeatureKey[];
  tiers: BillingPlanTier[];
}

/** A feature active now; `endsAt` is set while a removal or tier change is pending. */
export interface BillingPlanCurrentItem {
  featureKey: FeatureKey;
  tier: FeatureTier;
  endsAt: string | null;
}

/** A change that starts later; `tier: null` is a removal that takes effect on `startsAt`. */
export interface BillingPlanScheduledItem {
  featureKey: FeatureKey;
  tier: FeatureTier | null;
  startsAt: string;
}

export interface BillingPlanReadyResult {
  provisioning: false;
  countryCode: string;
  currency: string;
  readOnly: { reason: PlanReadOnlyReason } | null;
  trial: { active: boolean; planConfirmed: boolean };
  features: BillingPlanFeature[];
  current: BillingPlanCurrentItem[];
  scheduled: BillingPlanScheduledItem[] | null;
  /** The going-forward selection priced at the next period start; `null` when a price is missing. */
  totalMinor: number | null;
}

/** `GET /v1/billing/plan`: discriminated on `provisioning`, as the summary is. */
export type BillingPlanResult = BillingProvisioningResult | BillingPlanReadyResult;

export interface BillingPlanChange {
  featureKey: FeatureKey;
  kind: SelectionChangeKind;
  fromTier: FeatureTier | null;
  toTier: FeatureTier | null;
  /** `null` while suspended for payment ("at the reactivation payment"), operator-suspended or exempt. */
  effectiveFrom: string | null;
}

/** `POST /v1/billing/plan/preview`: nothing is saved (UC-136 main flow 2). */
export interface BillingPlanPreviewResult {
  changes: BillingPlanChange[];
  newTotalMinor: number;
  effectiveFrom: string | null;
  /** The next invoice is already paid, so every date moved to the following period (UC-136 A7). */
  deferredBecauseNextInvoicePaid: boolean;
}

/** The open charge a plan save leaves behind: what the page needs to offer "Pagar agora" (never the URL). */
export type BillingPlanSaveOpenCharge = Pick<
  BillingOpenCharge,
  'id' | 'amountMinor' | 'status' | 'hasPaymentLink'
>;

/** `PUT /v1/billing/plan` (UC-136 main flow 3, M26-S19b). */
export interface BillingPlanSaveResult {
  /** ISO-8601 UTC; set once the trial plan is confirmed (a save during the trial confirms it), `null` otherwise. */
  planConfirmedAt: string | null;
  /** What a preview of the same selection answers; `null` while `SUSPENDED` for a payment reason (applies at the payment). */
  effectiveFrom: string | null;
  deferredBecauseNextInvoicePaid: boolean;
  newTotalMinor: number;
  /** The invoice to pay now (the re-issued next-period charge, or the recovery charge while suspended), if any. */
  openCharge: BillingPlanSaveOpenCharge | null;
}

/** `POST /v1/billing/cancel`, a cancel that takes effect later (UC-133): access continues to `cancelAt`. */
export interface BillingCancelScheduledResult {
  /** ISO-8601 UTC: the end of the last paid period. */
  cancelAt: string;
}

/** `POST /v1/billing/cancel`, a cancel that takes effect now (UC-133 A3): nothing was paid. */
export interface BillingCancelImmediateResult {
  status: 'SUSPENDED';
  cancelAt: null;
}

export type BillingCancelResult = BillingCancelScheduledResult | BillingCancelImmediateResult;

/** `POST /v1/billing/discard` (UC-141): the earliest instant the daily sweep can erase the tenant (`suspended_at + 24 h`). */
export interface BillingDiscardResult {
  purgeAt: string;
}

/**
 * `POST /v1/billing/reactivate` (UC-134). `openCharge` is the one-month `RECOVERY` charge to pay
 * (never its URL: the web then calls `payment-link`), or `null` when a scheduled cancel was undone
 * or the old charge turned out to be the payment.
 */
export interface BillingReactivateResult {
  cancelAt: null;
  openCharge: BillingOpenCharge | null;
}

/** `POST /v1/billing/plan/confirm` (trial only, UC-136 A13). */
export interface BillingPlanConfirmResult {
  /** ISO-8601 UTC. */
  planConfirmedAt: string;
}

export interface BillingChargeLine {
  featureKey: FeatureKey;
  tier: FeatureTier;
  unitPriceMinor: number;
}

export interface BillingChargeHistoryItem {
  id: string;
  kind: ChargeKind;
  periodStart: string | null;
  periodEnd: string | null;
  dueDate: string;
  subtotalMinor: number;
  taxMinor: number;
  amountMinor: number;
  currency: string;
  status: ChargeStatus;
  method: PaymentMethod | null;
  paidAt: string | null;
  receiptUrl: string | null;
  lines: BillingChargeLine[];
  taxLines: never[];
}

/** `GET /v1/billing/charges` (Pattern A). */
export interface BillingChargesResult {
  items: BillingChargeHistoryItem[];
  pagination: Pagination;
}

/**
 * `POST /v1/billing/charges/{chargeId}/payment-link` (M26-S15, UC-119). A payable charge carries the
 * provider's hosted URL and its expiry (`expiresAt` is `null` when the provider gave none, never
 * invented); an already-paid charge (A4) carries neither and the page refreshes to the paid state.
 */
export type BillingPaymentLinkResult =
  | { status: 'PAID'; paymentUrl: null; expiresAt: null }
  | { status: Exclude<ChargeStatus, 'PAID'>; paymentUrl: string; expiresAt: string | null };

/** `POST /v1/billing/charges/{chargeId}/payment-return` (M26-S15, UC-119, UC-116). */
export interface BillingPaymentReturnResult {
  status: ChargeStatus;
  paymentConfirmationPending: boolean;
}

/**
 * `GET` / `PUT /v1/billing/identity` (M26-S16, UC-118): the tenant's billing identity. `taxId` is
 * normalised (no punctuation, upper case) and typed by `taxIdType`; the web formats it. A tenant
 * with no billing account yet (the provisioning window) answers `{ provisioning: true }` on `GET`.
 */
export interface BillingIdentityAddress {
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string | null;
  city: string;
  state: string;
  zipCode: string;
}

export interface BillingIdentityReadyResult {
  provisioning: false;
  taxIdType: 'CNPJ' | 'CPF' | 'EIN' | 'OTHER' | null;
  taxId: string | null;
  legalName: string | null;
  billingEmail: string | null;
  address: BillingIdentityAddress | null;
}

export type BillingIdentityResult = { provisioning: true } | BillingIdentityReadyResult;
