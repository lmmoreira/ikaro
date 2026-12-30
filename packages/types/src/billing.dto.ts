import type { ChatbotTier, CustomerFeatureKey, FeatureKey } from './enums';
import type { Pagination } from './pagination';

// Billing access resolution (M25-S13, UC-120). The backend answers the BFF with the full
// `BackendTenantAccessResponse`; the web only ever sees a role-reduced `BillingAccessResponse`.

export type TenantAccessStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED';

export interface TenantAccessFeatureDto {
  key: FeatureKey;
  tier: ChatbotTier | 'STANDARD';
}

/** `GET /v1/billing/access` for a `MANAGER`. */
export interface BillingAccessManagerResponse {
  status: TenantAccessStatus;
  operational: boolean;
  features: TenantAccessFeatureDto[];
}

/** `GET /v1/billing/access` for `STAFF`: no `status`, so staff never learn the tenant is `PAST_DUE`. */
export interface BillingAccessStaffResponse {
  operational: boolean;
  features: TenantAccessFeatureDto[];
}

/**
 * `GET /v1/billing/access` for a `CUSTOMER`: whether the tenant is operational and which of the
 * customer-facing features it holds. No tier, no other feature.
 */
export interface BillingAccessCustomerResponse {
  operational: boolean;
  features: CustomerFeatureKey[];
}

/** No role ever receives the suspension reason or the internal `provisional` / `degraded` markers. */
export type BillingAccessResponse =
  BillingAccessManagerResponse | BillingAccessStaffResponse | BillingAccessCustomerResponse;

/** `GET /internal/billing/suspended-tenant-ids` (backend, internal API key). */
export interface SuspendedTenantIdsResponse {
  tenantIds: string[];
}

// ── Manager billing reads (M26-S14, UC-117) ───────────────────────────────────────────────────
// The BFF -> web contract (docs/API_CONTRACTS.md § Billing — Manager API). The backend declares
// its own result types. Enums and numbers only: the web translates, and no URL appears here.

import type { BillingSuspensionReason } from './billing-suspension';

export { BILLING_SUSPENSION_REASONS } from './billing-suspension';
export type { BillingSuspensionReason } from './billing-suspension';
export { PURGE_PARTICIPANTS } from './purge-participants';
export type { PurgeParticipant } from './purge-participants';
export type BillingChargeKind = 'PERIOD' | 'RECOVERY';
export type BillingChargeStatus =
  'PENDING' | 'PAID' | 'OVERDUE' | 'FAILED' | 'CANCELED' | 'REFUNDED' | 'CHARGEBACK';
export type BillingPaymentMethod = 'PIX' | 'BOLETO' | 'CARD';

/** `unitPriceMinor` is `null` only when no price version is in force for the item (a logged data gap). */
export interface BillingSummaryItemDto {
  featureKey: FeatureKey;
  tier: ChatbotTier | 'STANDARD';
  unitPriceMinor: number | null;
}

/** The open `PERIOD` charge, or while `SUSPENDED` the open `RECOVERY` one. Never carries the URL. */
export interface BillingOpenChargeDto {
  id: string;
  kind: BillingChargeKind;
  dueDate: string;
  subtotalMinor: number;
  taxMinor: number;
  amountMinor: number;
  status: BillingChargeStatus;
  hasPaymentLink: boolean;
  paymentLinkExpiresAt: string | null;
}

export interface BillingUpcomingPriceChangeDto {
  featureKey: FeatureKey;
  tier: ChatbotTier | 'STANDARD';
  currentAmountMinor: number;
  newAmountMinor: number;
  effectiveFrom: string;
}

/** A tenant with no subscription row yet (UC-117 A9): nothing else is known. */
export interface BillingSummaryProvisioningResponse {
  provisioning: true;
}

/**
 * Formats (UC-117): every `…At` instant below (`trialEndsAt`, `pastDueSince`, `suspendsAt`,
 * `cancelAt`, `purgeAt`, `suspendedAt`, `cancelEffectiveAt`) is an ISO-8601 UTC string the page
 * formats in `timezone`; `nextDueDate`, `planConfirmationFallbackAt` and `nextInvoiceIssuesAt` are
 * calendar days (`YYYY-MM-DD`) that are never parsed as UTC instants.
 */
export interface BillingSummaryReadyResponse {
  provisioning: false;
  status: TenantAccessStatus;
  exempt: boolean;
  suspensionReason: BillingSuspensionReason | null;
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
  items: BillingSummaryItemDto[];
  totalMinor: number | null;
  openCharge: BillingOpenChargeDto | null;
  autoBilling: { mode: 'NONE'; status: 'INACTIVE'; label: null };
  paymentConfirmationPending: boolean;
  upcomingPriceChanges: BillingUpcomingPriceChangeDto[];
}

/** `GET /v1/billing/summary`: discriminated on `provisioning`. */
export type BillingSummaryResponse =
  BillingSummaryProvisioningResponse | BillingSummaryReadyResponse;

export type BillingPlanReadOnlyReason =
  'PAST_DUE' | 'OPERATOR_SUSPENDED' | 'CANCEL_SCHEDULED' | 'EXEMPT';

/** An announced future price of a tier (UC-136 price-change note); amounts are minor units. */
export interface BillingPlanUpcomingPriceDto {
  amountMinor: number;
  effectiveFrom: string;
}

/** One public list price (UC-128): the amount in force, and the announced next one when there is one. */
export interface PublicPriceItemDto {
  featureKey: FeatureKey;
  tier: ChatbotTier | 'STANDARD';
  amountMinor: number;
  upcoming?: BillingPlanUpcomingPriceDto;
}

/** A country a visitor can sign up from: its currency, whether prices include tax, and its price list. */
export interface PublicPricesOfferedResponse {
  countryCode: string;
  currency: string;
  taxBehavior: 'INCLUSIVE' | 'EXCLUSIVE';
  items: PublicPriceItemDto[];
}

/** A country outside the signup list, or one the platform does not know: not an error, just not offered. */
export interface PublicPricesNotOfferedResponse {
  items: [];
}

/**
 * `GET /v1/public/billing/prices?country=` (UC-128). The page narrows on `countryCode`: present means
 * the country is offered (its `items` may still be empty), absent means "not offered".
 */
export type PublicPricesResponse = PublicPricesOfferedResponse | PublicPricesNotOfferedResponse;

/** `unitPriceMinor` is `null` and `available` `false` when no selectable price is in force (UC-136 A6). */
export interface BillingPlanTierDto {
  tier: ChatbotTier | 'STANDARD';
  unitPriceMinor: number | null;
  available: boolean;
  upcoming?: BillingPlanUpcomingPriceDto;
}

export interface BillingPlanFeatureDto {
  featureKey: FeatureKey;
  /** Direct requirements: the features that must be in the plan for this one to be selected. */
  requires: FeatureKey[];
  tiers: BillingPlanTierDto[];
}

/** A feature active now; `endsAt` is set while a removal or tier change is pending. */
export interface BillingPlanCurrentItemDto {
  featureKey: FeatureKey;
  tier: ChatbotTier | 'STANDARD';
  endsAt: string | null;
}

/** A change that starts later; `tier: null` is a removal that takes effect on `startsAt`. */
export interface BillingPlanScheduledItemDto {
  featureKey: FeatureKey;
  tier: (ChatbotTier | 'STANDARD') | null;
  startsAt: string;
}

export interface BillingPlanReadyResponse {
  provisioning: false;
  countryCode: string;
  currency: string;
  readOnly: { reason: BillingPlanReadOnlyReason } | null;
  trial: { active: boolean; planConfirmed: boolean };
  features: BillingPlanFeatureDto[];
  current: BillingPlanCurrentItemDto[];
  scheduled: BillingPlanScheduledItemDto[] | null;
  /** The going-forward selection priced at the next period start; `null` when a price is missing. */
  totalMinor: number | null;
}

/** `GET /v1/billing/plan`: discriminated on `provisioning`, as the summary is. */
export type BillingPlanResponse = BillingSummaryProvisioningResponse | BillingPlanReadyResponse;

/** The body of `POST /v1/billing/plan/preview` and `PUT /v1/billing/plan`: the whole proposed selection (UC-136). */
export interface BillingPlanSelectionRequest {
  items: { featureKey: FeatureKey; tier: ChatbotTier | 'STANDARD' }[];
}

export type BillingPlanChangeKind = 'ADD' | 'REMOVE' | 'TIER_CHANGE';

export interface BillingPlanChangeDto {
  featureKey: FeatureKey;
  kind: BillingPlanChangeKind;
  fromTier: (ChatbotTier | 'STANDARD') | null;
  toTier: (ChatbotTier | 'STANDARD') | null;
  /** `null` while suspended for payment ("at the reactivation payment"), operator-suspended or exempt. */
  effectiveFrom: string | null;
}

/** `POST /v1/billing/plan/preview`: nothing is saved (UC-136 main flow 2). */
export interface BillingPlanPreviewResponse {
  changes: BillingPlanChangeDto[];
  newTotalMinor: number;
  effectiveFrom: string | null;
  /** The next invoice is already paid, so every date moved to the following period (UC-136 A7). */
  deferredBecauseNextInvoicePaid: boolean;
}

/** The open charge a plan save leaves behind: what the page needs to offer "Pagar agora" (never the URL). */
export type BillingPlanSaveOpenChargeDto = Pick<
  BillingOpenChargeDto,
  'id' | 'amountMinor' | 'status' | 'hasPaymentLink'
>;

/** `PUT /v1/billing/plan` (UC-136 main flow 3, M26-S19b). */
export interface BillingPlanSaveResponse {
  /** ISO-8601 UTC; set once the trial plan is confirmed (a save during the trial confirms it), `null` otherwise. */
  planConfirmedAt: string | null;
  /** What a preview of the same selection answers; `null` while `SUSPENDED` for a payment reason (applies at the payment). */
  effectiveFrom: string | null;
  deferredBecauseNextInvoicePaid: boolean;
  newTotalMinor: number;
  /** The invoice to pay now (the re-issued next-period charge, or the recovery charge while suspended), if any. */
  openCharge: BillingPlanSaveOpenChargeDto | null;
}

/** `POST /v1/billing/cancel`, a cancel that takes effect later (UC-133): access continues to `cancelAt`. */
export interface BillingCancelScheduledResponse {
  /** ISO-8601 UTC: the end of the last paid period. */
  cancelAt: string;
}

/** `POST /v1/billing/cancel`, a cancel that takes effect now (UC-133 A3): nothing was paid. */
export interface BillingCancelImmediateResponse {
  status: 'SUSPENDED';
  cancelAt: null;
}

export type BillingCancelResponse = BillingCancelScheduledResponse | BillingCancelImmediateResponse;

/** `POST /v1/billing/discard` (UC-141): the earliest instant the daily sweep can erase the tenant (`suspended_at + 24 h`). */
export interface BillingDiscardResponse {
  purgeAt: string;
}

/**
 * `POST /v1/billing/reactivate` (UC-134). `openCharge` is the one-month `RECOVERY` charge to pay
 * (never its URL: the web then calls `payment-link`), or `null` when a scheduled cancel was undone
 * or the old charge turned out to be the payment.
 */
export interface BillingReactivateResponse {
  cancelAt: null;
  openCharge: BillingOpenChargeDto | null;
}

/** `POST /v1/billing/plan/confirm` (trial only, UC-136 A13). */
export interface BillingPlanConfirmResponse {
  /** ISO-8601 UTC. */
  planConfirmedAt: string;
}

export interface BillingChargeLineDto {
  featureKey: FeatureKey;
  tier: ChatbotTier | 'STANDARD';
  unitPriceMinor: number;
}

export interface BillingChargeHistoryItemDto {
  id: string;
  kind: BillingChargeKind;
  periodStart: string | null;
  periodEnd: string | null;
  dueDate: string;
  subtotalMinor: number;
  taxMinor: number;
  amountMinor: number;
  currency: string;
  status: BillingChargeStatus;
  method: BillingPaymentMethod | null;
  paidAt: string | null;
  receiptUrl: string | null;
  lines: BillingChargeLineDto[];
  taxLines: never[];
}

/** `GET /v1/billing/charges` (Pattern A). */
export interface BillingChargesResponse {
  items: BillingChargeHistoryItemDto[];
  pagination: Pagination;
}

/**
 * `POST /v1/billing/charges/{chargeId}/payment-link` (M26-S15, UC-119). A payable charge carries the
 * provider's hosted URL and its expiry (`expiresAt` is `null` when the provider gave none, never
 * invented); an already-paid charge (A4) carries neither and the page refreshes to the paid state.
 */
export type BillingPaymentLinkResponse =
  | { status: 'PAID'; paymentUrl: null; expiresAt: null }
  | { status: Exclude<BillingChargeStatus, 'PAID'>; paymentUrl: string; expiresAt: string | null };

/** `POST /v1/billing/charges/{chargeId}/payment-return` (M26-S15, UC-119, UC-116). */
export interface BillingPaymentReturnResponse {
  status: BillingChargeStatus;
  paymentConfirmationPending: boolean;
}

/**
 * `GET` / `PUT /v1/billing/identity` (M26-S16, UC-118): the tenant's billing identity. `taxId` is
 * normalised (no punctuation, upper case) and typed by `taxIdType`; the web formats it. A tenant
 * with no billing account yet (the provisioning window) answers `{ provisioning: true }` on `GET`.
 */
export interface BillingIdentityAddressDto {
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string | null;
  city: string;
  state: string;
  zipCode: string;
}

export interface BillingIdentityReadyResponse {
  provisioning: false;
  taxIdType: 'CNPJ' | 'CPF' | 'EIN' | 'OTHER' | null;
  taxId: string | null;
  legalName: string | null;
  billingEmail: string | null;
  address: BillingIdentityAddressDto | null;
}

export type BillingIdentityResponse = { provisioning: true } | BillingIdentityReadyResponse;

/**
 * `PUT /v1/billing/identity` body (M26-S29): a field-by-field patch. A field left out is untouched;
 * `null` or a blank string clears `legalName` and `billingEmail` (and a tax id the country does not
 * require); a BR tax id is refused when cleared; a `taxIdType` needs a `taxId` beside it; `address`
 * merges over the stored one, is never `null`, and is complete once merged or refused.
 *
 * The web never imports `@ikaro/validation`, so the request type lives here; the runtime schema is
 * `BillingIdentityUpdateSchema` in `@ikaro/validation`.
 */
export interface BillingIdentityAddressPatch {
  street?: string;
  number?: string;
  complement?: string | null;
  neighborhood?: string | null;
  city?: string;
  state?: string;
  zipCode?: string;
}

export interface BillingIdentityUpdateRequest {
  taxIdType?: 'CNPJ' | 'CPF' | 'EIN' | 'OTHER' | null;
  taxId?: string | null;
  legalName?: string | null;
  billingEmail?: string | null;
  address?: BillingIdentityAddressPatch;
}

// ── The owner's "Somente Ikaro" section (M26-S42, UC-111 / UC-112 / UC-137) ────────────────────
// The BFF answers the platform owner's dashboard with these. Nothing here is a provider URL or a
// payment link: the operator sees charge facts and subscription state only.

/** `GET /v1/billing/operator/context`: whether the signed-in manager belongs to the platform owner. */
export interface BillingOperatorContextResponse {
  isPlatformOwner: boolean;
}

export interface BillingOperatorChargeFactDto {
  id: string;
  kind: BillingChargeKind;
  status: BillingChargeStatus;
  amountMinor: number;
  currency: string;
  /** `YYYY-MM-DD`. */
  dueDate: string;
}

/** The states of a tenant purge job (`billing.tenant_purge_jobs.status`, UC-132, UC-149). */
export type BillingPurgeJobStatus = 'REQUESTED' | 'IN_PROGRESS' | 'FAILED' | 'COMPLETED';

/**
 * A tenant's latest purge job on the owner's row (UC-149). `participant`, `reason` and
 * `failureCode` are plain strings: the BFF forwards the backend's closed sets without a second copy
 * to keep in step, and the screen maps the ones it knows and shows the raw code for any other.
 * Never raw exception text or personal data: `failureConstraint` is a PostgreSQL constraint name.
 */
export interface BillingOperatorPurgeJobDto {
  id: string;
  status: BillingPurgeJobStatus;
  reason: string;
  requestedAt: string;
  completedParticipants: number;
  totalParticipants: number;
  steps: { participant: string; completedAt: string }[];
  failedParticipant?: string;
  failureCode?: string;
  failureConstraint?: string;
  /** In flight with no committed progress for an hour: "Tentar novamente" is accepted. */
  stalled: boolean;
  /** The PROVIDER step left open charges it could not cancel. */
  providerIncomplete: boolean;
}

export interface BillingOperatorAccountDto {
  tenantId: string;
  /** `null` when the tenant row is gone (an orphan subscription). */
  name: string | null;
  slug: string | null;
  status: TenantAccessStatus;
  suspensionReason: BillingSuspensionReason | null;
  exempt: boolean;
  trialEndsAt: string | null;
  graceUntil: string | null;
  pastDueSince: string | null;
  suspendedAt: string | null;
  hasEverPaid: boolean;
  overdueDays: number | null;
  lastCharge: BillingOperatorChargeFactDto | null;
  openRecovery: BillingOperatorChargeFactDto | null;
  /** The latest purge job, or `null` when the tenant never had one. A completed tenant is on this list only for an exact `tenantId` lookup. */
  purgeJob: BillingOperatorPurgeJobDto | null;
  /** The delete is offered now: the same rule the delete enforces. */
  canDelete: boolean;
  /** When the delete becomes available (a suspension younger than 24 h); `null` otherwise. */
  deleteAvailableAt: string | null;
  /** A charge still waits for the payment provider to confirm its cancel. */
  providerCancellationPending: boolean;
}

/** `GET /v1/billing/operator/accounts`. */
export interface BillingOperatorAccountsResponse {
  items: BillingOperatorAccountDto[];
  pagination: Pagination;
}

/** `POST /v1/billing/operator/accounts/{tenantId}/delete` (202): the purge job was requested. */
export interface BillingOperatorPurgeRequestedResponse {
  purgeJobId: string;
  status: 'REQUESTED';
}

/** `POST /v1/billing/operator/accounts/{tenantId}/purge/retry` (202): which phase was published again. */
export interface BillingOperatorPurgeRetryResponse {
  purgeJobId: string;
  phase: 'REQUESTED' | 'ROOT';
}

/** The answer of every account write: the subscription state after it. */
export interface BillingOperatorStateResponse {
  status: TenantAccessStatus;
  suspensionReason: BillingSuspensionReason | null;
  exempt: boolean;
  graceUntil: string | null;
}

export interface BillingOperatorPriceDto {
  featureKey: FeatureKey;
  tier: ChatbotTier | 'STANDARD';
  cycle: 'MONTHLY' | 'ANNUAL';
  currency: string;
  /** What a subscriber pays today; `null` when every version starts later. */
  amountMinor: number | null;
  selectable: boolean;
  upcoming: { amountMinor: number; effectiveFrom: string; announcedAt: string | null } | null;
}

/** `GET /v1/billing/operator/prices`. */
export interface BillingOperatorPricesResponse {
  countryCode: string;
  currency: string;
  items: BillingOperatorPriceDto[];
}

/** `PUT /v1/billing/operator/prices` (always 200 from the BFF): a created price or a hidden one. */
export type BillingOperatorPutPriceResponse =
  { priceId: string; versionId: string } | { priceId: string; selectable: false };

export interface BillingOperatorAdjustPreviewResponse {
  batchPreview: {
    featureKey: FeatureKey;
    tier: ChatbotTier | 'STANDARD';
    cycle: string;
    oldAmountMinor: number;
    newAmountMinor: number;
  }[];
  unchanged: {
    featureKey: FeatureKey;
    tier: ChatbotTier | 'STANDARD';
    cycle: string;
    amountMinor: number;
  }[];
  affectedTenants: number;
  /** Tenant totals before and after, keyed by an opaque id: never a name. */
  sampleTenantTotals: { tenantId: string; oldTotalMinor: number; newTotalMinor: number }[];
  minNoticeDays: number;
  effectiveFrom: string;
  previewHash: string;
}

export interface BillingOperatorAdjustAppliedResponse {
  batchId: string;
  versions: number;
  affectedTenants: number;
  announced: true;
}

export interface BillingOperatorSchedulePreviewResponse {
  affectedTenants: number;
  currency: string;
  oldAmountMinor: number;
  newAmountMinor: number;
  minNoticeDays: number;
  effectiveFrom: string;
}

export interface BillingOperatorScheduleAppliedResponse {
  versionId: string;
  affectedTenants: number;
  announced: true;
}
