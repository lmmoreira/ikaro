import type { BillingChargesResponse, BillingSummaryResponse } from '@ikaro/types';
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
