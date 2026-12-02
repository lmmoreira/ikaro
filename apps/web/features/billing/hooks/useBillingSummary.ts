import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
  const queryClient = useQueryClient();

  // `initialData` only seeds a query that does not exist yet. The query client outlives a client
  // navigation, so a revisit inside the stale window finds the earlier answer and would keep showing
  // it although the server has just read a newer one (a payment, a suspension). A server answer that
  // arrives with a render replaces the cached one; a client update made later (polling, a mutation)
  // is not undone, because the effect runs only when the server hands over a new answer.
  // When the server read failed (no `initialData`) but an earlier answer is cached, that answer is not
  // known to be current: it is refetched now, and the page says so if that fails too.
  useEffect(() => {
    const queryKey = billingSummaryKey(tenantId);
    if (initialData !== undefined) {
      queryClient.setQueryData(queryKey, initialData);
    } else if (queryClient.getQueryData(queryKey) !== undefined) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [initialData, queryClient, tenantId]);

  return useQuery({
    queryKey: billingSummaryKey(tenantId),
    queryFn: getBillingSummary,
    initialData,
    staleTime: SUMMARY_STALE_MS,
  });
}
