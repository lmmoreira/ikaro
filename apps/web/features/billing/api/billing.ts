import type {
  BillingChargesResponse,
  BillingPaymentLinkResponse,
  BillingPaymentReturnResponse,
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
