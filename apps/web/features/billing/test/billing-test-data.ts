import type {
  BillingChargeHistoryItemDto,
  BillingOpenChargeDto,
  BillingPlanPreviewResponse,
  BillingPlanReadyResponse,
  BillingPlanSaveResponse,
  BillingPlanTierDto,
  BillingSummaryItemDto,
  BillingSummaryReadyResponse,
} from '@ikaro/types';

// The BR list prices of the whole plan (HOTSITE 49 + BOOKING 109 + LOYALTY 29 + CHATBOT Basic 39 +
// LEAD_FORM 19 = R$ 245,00), as the prototypes draw it.
const DEFAULT_ITEMS: BillingSummaryItemDto[] = [
  { featureKey: 'HOTSITE', tier: 'STANDARD', unitPriceMinor: 4900 },
  { featureKey: 'BOOKING', tier: 'STANDARD', unitPriceMinor: 10900 },
  { featureKey: 'LOYALTY', tier: 'STANDARD', unitPriceMinor: 2900 },
  { featureKey: 'CHATBOT', tier: 'BASIC', unitPriceMinor: 3900 },
  { featureKey: 'LEAD_FORM', tier: 'STANDARD', unitPriceMinor: 1900 },
];

// Test data for the billing page specs. The defaults are an ACTIVE, paid-up BR tenant with nothing
// open (the common case, prototype `01s`); each state is that summary plus the fields that make it
// different, so a spec names only what it is about. Dates are fixed on purpose: the page formats a
// stored day or instant, it never reads "today".
export function makeBillingSummary(
  overrides: Partial<BillingSummaryReadyResponse> = {},
): BillingSummaryReadyResponse {
  return {
    provisioning: false,
    status: 'ACTIVE',
    exempt: false,
    suspensionReason: null,
    currency: 'BRL',
    countryCode: 'BR',
    timezone: 'America/Sao_Paulo',
    cycle: 'MONTHLY',
    nextCycle: null,
    nextCycleFrom: null,
    trialEndsAt: null,
    nextDueDate: '2026-11-10',
    pastDueSince: null,
    suspendsAt: null,
    cancelAt: null,
    purgeAt: null,
    suspendedAt: null,
    hasEverPaid: true,
    nextInvoiceIssuesAt: '2026-10-31',
    canCancel: true,
    cancelEffectiveAt: '2026-11-10T02:59:59.999Z',
    planConfirmationRequired: false,
    planConfirmationFallbackAt: null,
    canDiscard: false,
    firstChargePaid: true,
    addressRequired: false,
    items: DEFAULT_ITEMS,
    totalMinor: 24500,
    openCharge: null,
    autoBilling: { mode: 'NONE', status: 'INACTIVE', label: null },
    paymentConfirmationPending: false,
    upcomingPriceChanges: [],
    ...overrides,
  };
}

export function makeOpenCharge(
  overrides: Partial<BillingOpenChargeDto> = {},
): BillingOpenChargeDto {
  return {
    id: '10000000-0000-4000-8000-0000000000c0',
    kind: 'PERIOD',
    dueDate: '2026-11-10',
    subtotalMinor: 24500,
    taxMinor: 0,
    amountMinor: 24500,
    status: 'PENDING',
    hasPaymentLink: true,
    paymentLinkExpiresAt: '2026-11-09T12:00:00.000Z',
    ...overrides,
  };
}

export function makeBillingCharge(
  overrides: Partial<BillingChargeHistoryItemDto> = {},
): BillingChargeHistoryItemDto {
  return {
    id: 'charge-1',
    kind: 'PERIOD',
    periodStart: '2026-10-10',
    periodEnd: '2026-11-09',
    dueDate: '2026-10-10',
    subtotalMinor: 24500,
    taxMinor: 0,
    amountMinor: 24500,
    currency: 'BRL',
    status: 'PAID',
    method: 'PIX',
    paidAt: '2026-10-08T15:00:00.000Z',
    receiptUrl: 'https://receipts.example/charge-1',
    lines: [],
    taxLines: [],
    ...overrides,
  };
}

function priced(
  tier: BillingPlanTierDto['tier'],
  unitPriceMinor: number | null,
): BillingPlanTierDto {
  return { tier, unitPriceMinor, available: unitPriceMinor !== null };
}

const PLAN_FEATURES: BillingPlanReadyResponse['features'] = [
  { featureKey: 'HOTSITE', requires: [], tiers: [priced('STANDARD', 4900)] },
  { featureKey: 'BOOKING', requires: ['HOTSITE'], tiers: [priced('STANDARD', 10900)] },
  { featureKey: 'LOYALTY', requires: ['BOOKING'], tiers: [priced('STANDARD', 2900)] },
  {
    featureKey: 'CHATBOT',
    requires: ['HOTSITE'],
    tiers: [priced('BASIC', 3900), priced('PLUS', 7900)],
  },
  { featureKey: 'LEAD_FORM', requires: ['HOTSITE'], tiers: [priced('STANDARD', 1900)] },
];

// `GET /billing/plan` for the same tenant as `makeBillingSummary`: every feature selected, chatbot on
// Básico, nothing scheduled, the plan editable (prototype `08`).
export function makeBillingPlan(
  overrides: Partial<BillingPlanReadyResponse> = {},
): BillingPlanReadyResponse {
  return {
    provisioning: false,
    countryCode: 'BR',
    currency: 'BRL',
    readOnly: null,
    trial: { active: false, planConfirmed: false },
    features: PLAN_FEATURES,
    current: DEFAULT_ITEMS.map(({ featureKey, tier }) => ({ featureKey, tier, endsAt: null })),
    scheduled: null,
    totalMinor: 24500,
    ...overrides,
  };
}

export function makePlanPreview(
  overrides: Partial<BillingPlanPreviewResponse> = {},
): BillingPlanPreviewResponse {
  return {
    changes: [],
    newTotalMinor: 24500,
    effectiveFrom: '2026-11-10',
    deferredBecauseNextInvoicePaid: false,
    ...overrides,
  };
}

export function makePlanSave(
  overrides: Partial<BillingPlanSaveResponse> = {},
): BillingPlanSaveResponse {
  return {
    planConfirmedAt: null,
    effectiveFrom: '2026-11-10',
    deferredBecauseNextInvoicePaid: false,
    newTotalMinor: 24500,
    openCharge: null,
    ...overrides,
  };
}
