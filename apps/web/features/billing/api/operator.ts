import type {
  BillingOperatorAccountsResponse,
  BillingOperatorAdjustAppliedResponse,
  BillingOperatorAdjustPreviewResponse,
  BillingOperatorPricesResponse,
  BillingOperatorPurgeRequestedResponse,
  BillingOperatorPurgeRetryResponse,
  BillingOperatorPutPriceResponse,
  BillingOperatorScheduleAppliedResponse,
  BillingOperatorSchedulePreviewResponse,
  BillingOperatorStateResponse,
  FeatureKey,
  TenantAccessStatus,
} from '@ikaro/types';
import { bffClient } from '@/shared/lib/api/bff-client';

// The platform owner's "Somente Ikaro" calls (M26-S42, UC-111 / UC-112 / UC-137). The tenant and the
// audit actor come from the session, never from an argument: no function here takes either.

const BASE = '/billing/operator';

export interface OperatorAccountsQuery {
  readonly status?: TenantAccessStatus;
  readonly tenantId?: string;
  readonly limit: number;
  readonly offset: number;
}

export async function getOperatorAccounts(
  query: OperatorAccountsQuery,
): Promise<BillingOperatorAccountsResponse> {
  const res = await bffClient.get<BillingOperatorAccountsResponse>(`${BASE}/accounts`, {
    params: {
      status: query.status,
      tenantId: query.tenantId,
      limit: query.limit,
      offset: query.offset,
    },
  });
  return res.data;
}

export type OperatorAccountAction = 'suspend' | 'unsuspend' | 'grace' | 'exempt';

export interface OperatorAccountWrite {
  readonly tenantId: string;
  readonly reason: string;
  // `grace`: the instant the grace runs to (ISO-8601 UTC).
  readonly graceUntil?: string;
  // `exempt`: the value to set (true grants free access, false clears it).
  readonly exempt?: boolean;
}

// Suspend, unsuspend and grace are POSTs and exempt is a PUT, as the backend routes are.
export async function writeOperatorAccount(
  action: OperatorAccountAction,
  { tenantId, reason, graceUntil, exempt }: OperatorAccountWrite,
): Promise<BillingOperatorStateResponse> {
  const url = `${BASE}/accounts/${encodeURIComponent(tenantId)}/${action}`;
  if (action === 'exempt') {
    const res = await bffClient.put<BillingOperatorStateResponse>(url, { reason, exempt });
    return res.data;
  }
  const body = action === 'grace' ? { reason, graceUntil } : { reason };
  const res = await bffClient.post<BillingOperatorStateResponse>(url, body);
  return res.data;
}

export interface OperatorDeleteRequest {
  readonly tenantId: string;
  readonly reason: string;
  // The typed slug, re-checked by the server (UC-147): never the tenant's own value filled in by us.
  readonly confirmSlug: string;
}

// UC-147: asks for the erase of a suspended tenant. 202: the purge job was requested.
export async function deleteOperatorAccount({
  tenantId,
  reason,
  confirmSlug,
}: OperatorDeleteRequest): Promise<BillingOperatorPurgeRequestedResponse> {
  const res = await bffClient.post<BillingOperatorPurgeRequestedResponse>(
    `${BASE}/accounts/${encodeURIComponent(tenantId)}/delete`,
    { reason, confirmSlug },
  );
  return res.data;
}

// UC-149: resumes a failed or stalled purge. No body: the backend re-checks the job under its lock.
export async function retryOperatorPurge(
  tenantId: string,
): Promise<BillingOperatorPurgeRetryResponse> {
  const res = await bffClient.post<BillingOperatorPurgeRetryResponse>(
    `${BASE}/accounts/${encodeURIComponent(tenantId)}/purge/retry`,
    {},
  );
  return res.data;
}

export async function getOperatorPrices(
  countryCode: string,
): Promise<BillingOperatorPricesResponse> {
  const res = await bffClient.get<BillingOperatorPricesResponse>(`${BASE}/prices`, {
    params: { countryCode },
  });
  return res.data;
}

export interface PriceTarget {
  readonly featureKey: FeatureKey;
  readonly tier: string;
}

export interface OperatorAdjustRequest {
  readonly countryCode: string;
  readonly percent: number;
  readonly roundToMinor: number;
  // `YYYY-MM-DD`.
  readonly effectiveFrom: string;
  readonly reason: string;
  readonly exclude?: readonly PriceTarget[];
}

// The dry run: nothing is saved or sent, the answer carries the `previewHash` the apply must repeat.
export async function previewOperatorAdjust(
  body: OperatorAdjustRequest,
): Promise<BillingOperatorAdjustPreviewResponse> {
  const res = await bffClient.post<BillingOperatorAdjustPreviewResponse>(
    `${BASE}/prices/adjust`,
    body,
    { params: { dryRun: true } },
  );
  return res.data;
}

export async function applyOperatorAdjust(
  body: OperatorAdjustRequest & { readonly expectedPreviewHash: string },
): Promise<BillingOperatorAdjustAppliedResponse> {
  const res = await bffClient.post<BillingOperatorAdjustAppliedResponse>(
    `${BASE}/prices/adjust`,
    body,
  );
  return res.data;
}

export interface OperatorScheduleRequest extends PriceTarget {
  readonly countryCode: string;
  readonly amountMinor: number;
  readonly effectiveFrom: string;
  readonly reason: string;
}

function scheduleUrl({ featureKey, countryCode, tier }: OperatorScheduleRequest): string {
  const segments = [featureKey, countryCode, tier].map(encodeURIComponent).join('/');
  return `${BASE}/prices/${segments}/versions`;
}

export async function previewOperatorSchedule(
  request: OperatorScheduleRequest,
): Promise<BillingOperatorSchedulePreviewResponse> {
  const { amountMinor, effectiveFrom, reason } = request;
  const res = await bffClient.post<BillingOperatorSchedulePreviewResponse>(
    scheduleUrl(request),
    { amountMinor, effectiveFrom, reason },
    { params: { dryRun: true } },
  );
  return res.data;
}

export async function applyOperatorSchedule(
  request: OperatorScheduleRequest,
): Promise<BillingOperatorScheduleAppliedResponse> {
  const { amountMinor, effectiveFrom, reason } = request;
  const res = await bffClient.post<BillingOperatorScheduleAppliedResponse>(scheduleUrl(request), {
    amountMinor,
    effectiveFrom,
    reason,
  });
  return res.data;
}

export interface OperatorCreatePriceRequest extends PriceTarget {
  readonly countryCode: string;
  readonly cycle: 'MONTHLY';
  readonly amountMinor: number;
  readonly currency: string;
  readonly reason: string;
}

export interface OperatorHidePriceRequest extends PriceTarget {
  readonly countryCode: string;
  readonly cycle: 'MONTHLY';
  readonly reason: string;
}

// One route: a body with `selectable: false` stops offering a price, any other creates one.
export async function createOperatorPrice(
  body: OperatorCreatePriceRequest,
): Promise<BillingOperatorPutPriceResponse> {
  const res = await bffClient.put<BillingOperatorPutPriceResponse>(`${BASE}/prices`, body);
  return res.data;
}

export async function hideOperatorPrice(
  body: OperatorHidePriceRequest,
): Promise<BillingOperatorPutPriceResponse> {
  const res = await bffClient.put<BillingOperatorPutPriceResponse>(`${BASE}/prices`, {
    ...body,
    selectable: false,
  });
  return res.data;
}
