import type {
  BillingCancelResponse,
  BillingChargesResponse,
  BillingDiscardResponse,
  BillingIdentityReadyResponse,
  BillingIdentityResponse,
  BillingIdentityUpdateRequest,
  BillingPaymentLinkResponse,
  BillingPaymentReturnResponse,
  BillingPlanPreviewResponse,
  BillingPlanResponse,
  BillingPlanSaveResponse,
  BillingPlanSelectionRequest,
  BillingReactivateResponse,
  BillingSummaryResponse,
} from '@ikaro/types';
import { bffClient } from '@/shared/lib/api/bff-client';

// GET /v1/billing/summary (UC-117, MANAGER): status, dates, plan, total, open charge. The tenant
// comes from the session, so no id is sent.
export async function getBillingSummary(): Promise<BillingSummaryResponse> {
  const res = await bffClient.get<BillingSummaryResponse>('/billing/summary');
  return res.data;
}

export interface BillingChargesPage {
  readonly limit: number;
  readonly offset: number;
}

// GET /v1/billing/charges?limit=&offset= (Pattern A, newest first).
export async function getBillingCharges({
  limit,
  offset,
}: BillingChargesPage): Promise<BillingChargesResponse> {
  const res = await bffClient.get<BillingChargesResponse>('/billing/charges', {
    params: { limit, offset },
  });
  return res.data;
}

// POST /v1/billing/charges/{chargeId}/payment-link (UC-119): the provider's hosted payment URL for an
// open charge, or `{ status: 'PAID', paymentUrl: null }` when it was paid meanwhile (A4, not an error).
export async function createPaymentLink(chargeId: string): Promise<BillingPaymentLinkResponse> {
  const res = await bffClient.post<BillingPaymentLinkResponse>(
    `/billing/charges/${encodeURIComponent(chargeId)}/payment-link`,
  );
  return res.data;
}

// POST /v1/billing/charges/{chargeId}/payment-return (UC-119): the manager came back from the hosted
// page. It never fails because the provider is unreachable, so only the id can be refused (404).
export async function reportPaymentReturn(chargeId: string): Promise<BillingPaymentReturnResponse> {
  const res = await bffClient.post<BillingPaymentReturnResponse>(
    `/billing/charges/${encodeURIComponent(chargeId)}/payment-return`,
  );
  return res.data;
}

// GET /v1/billing/identity (UC-118, MANAGER): the tax id (normalised), legal name, billing e-mail and
// address, or `{ provisioning: true }` while the billing account does not exist yet (UC-117 A9).
export async function getBillingIdentity(): Promise<BillingIdentityResponse> {
  const res = await bffClient.get<BillingIdentityResponse>('/billing/identity');
  return res.data;
}

// PUT /v1/billing/identity (UC-118): a patch of the fields that changed; answers the saved identity.
// While the account is still being created it is a retryable `503 BILLING_PROVISIONING`.
export async function updateBillingIdentity(
  body: BillingIdentityUpdateRequest,
): Promise<BillingIdentityReadyResponse> {
  const res = await bffClient.put<BillingIdentityReadyResponse>('/billing/identity', body);
  return res.data;
}

// GET /v1/billing/plan (UC-136, MANAGER): the catalog for the tenant's country, the selection active
// now (`current`), what starts or stops later (`scheduled`), the read-only reason and the trial state.
// `{ provisioning: true }` while the billing account does not exist yet (UC-117 A9).
export async function getBillingPlan(): Promise<BillingPlanResponse> {
  const res = await bffClient.get<BillingPlanResponse>('/billing/plan');
  return res.data;
}

// POST /v1/billing/plan/preview: what the proposed selection would change and what it would cost.
// Nothing is saved. The caller's `signal` cancels the request when the selection changes again.
export async function previewBillingPlan(
  body: BillingPlanSelectionRequest,
  signal?: AbortSignal,
): Promise<BillingPlanPreviewResponse> {
  const res = await bffClient.post<BillingPlanPreviewResponse>('/billing/plan/preview', body, {
    signal,
  });
  return res.data;
}

// PUT /v1/billing/plan: schedules the selection for the next paid period. During an unconfirmed trial
// the same call also confirms the plan (UC-136 A3), so the page never calls `POST …/plan/confirm`.
export async function saveBillingPlan(
  body: BillingPlanSelectionRequest,
): Promise<BillingPlanSaveResponse> {
  const res = await bffClient.put<BillingPlanSaveResponse>('/billing/plan', body);
  return res.data;
}

// POST /v1/billing/cancel (UC-133, MANAGER, no body): schedules the cancel at the end of the last paid
// period (`{ cancelAt }`) or suspends at once (`{ status: 'SUSPENDED', cancelAt: null }`). The page's
// wording is chosen before the click; this answer is the authoritative outcome.
export async function cancelBillingSubscription(): Promise<BillingCancelResponse> {
  const res = await bffClient.post<BillingCancelResponse>('/billing/cancel');
  return res.data;
}

// POST /v1/billing/reactivate (UC-134, MANAGER, no body): undoes a scheduled cancel (`openCharge: null`)
// or issues the one-month recovery charge. It never returns a URL: the web then calls `payment-link`.
export async function reactivateBillingSubscription(): Promise<BillingReactivateResponse> {
  const res = await bffClient.post<BillingReactivateResponse>('/billing/reactivate');
  return res.data;
}

// POST /v1/billing/discard (UC-141, MANAGER): the manager discards a never-paid tenant by typing its slug.
// The backend owns every rule (eligibility, the slug check): a suspension with the reason `SELF_DISCARD`
// answers `{ purgeAt }`, the earliest instant the daily sweep can erase the tenant. A refusal is a typed
// `409` (`BILLING_DISCARD_NOT_ALLOWED`, `BILLING_PURGE_IN_PROGRESS`) or the slug-mismatch `400`.
export async function discardTrial(confirmSlug: string): Promise<BillingDiscardResponse> {
  const res = await bffClient.post<BillingDiscardResponse>('/billing/discard', { confirmSlug });
  return res.data;
}
