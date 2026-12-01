import { useQuery } from '@tanstack/react-query';
import type { BillingSummaryResponse } from '@ikaro/types';
import { getBillingSummary } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';

// The one summary key of the billing area (Wave-4 rule 1): the Resumo, the tabs and the dashboard
// banner (S32) read it, and every billing mutation (pay, identity, plan, cancel, reactivate)
// invalidates it. The tenant comes from `useTenant()`, so a tenant switch never shows stale data.
export function billingSummaryKey(tenantId: string): readonly ['billing', 'summary', string] {
  return ['billing', 'summary', tenantId];
}

// The server read of the page is fresh for this long: without it the query would refetch the same
// answer the moment the page mounts. A payment is picked up by the polling (S28) and every billing
// mutation invalidates the key, so the window never hides a change the manager made.
const SUMMARY_STALE_MS = 30_000;

// `initialData` is the server read of the page (absent when it failed: the query then fetches and
// the page shows its retry).
export function useBillingSummary(initialData?: BillingSummaryResponse) {
  const { tenantId } = useTenant();
  return useQuery({
    queryKey: billingSummaryKey(tenantId),
    queryFn: getBillingSummary,
    initialData,
    staleTime: SUMMARY_STALE_MS,
  });
}
