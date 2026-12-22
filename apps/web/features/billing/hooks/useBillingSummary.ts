import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query';
import { getBillingSummary } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { billingPlanKey } from './useBillingPlan';

// The one summary key of the billing area (Wave-4 rule 1): the Resumo, the tabs and the dashboard
// banner (S32) read it, and every billing mutation (pay, identity, plan, cancel, reactivate)
// invalidates it. The tenant comes from `useTenant()`, so a tenant switch never shows stale data.
export function billingSummaryKey(tenantId: string): readonly ['billing', 'summary', string] {
  return ['billing', 'summary', tenantId];
}

// The client query is the only source of the summary: the page does not read it on the server, so
// there is no second answer to reconcile with the cache. Billing state changes outside the page (a
// payment, a suspension) and UC-113 A3 says the page's own reads are never cached, so the answer is
// never fresh: `staleTime: 0` overrides the app-wide 30 s default and a revisit reads it again on
// mount and on window focus. The earlier answer stays on screen meanwhile, and a failed read keeps it
// and sets `isError`, which the page reports.
//
// The options are shared so that a second observer of the same query (the payment polling of the
// Resumo) reads exactly what the page reads, with the same key and function.
export function billingSummaryQueryOptions(tenantId: string) {
  return queryOptions({
    queryKey: billingSummaryKey(tenantId),
    queryFn: getBillingSummary,
    staleTime: 0,
  });
}

export function useBillingSummary() {
  const { tenantId } = useTenant();
  return useQuery(billingSummaryQueryOptions(tenantId));
}

export interface InvalidateBillingReadsOptions {
  // `false` marks the reads stale without refetching the ones on screen: the discard page ends on a
  // static message from the `200` itself and must not read the summary again, while the next visit to
  // the billing page (`staleTime: 0`) still reads it fresh. Every other mutation refetches.
  readonly refetch?: boolean;
}

// What every billing mutation (pay, identity, plan, cancel, reactivate) refreshes: the summary the
// Resumo and the tabs read, and the charge history of the Cobranças tab. A payment changes both (the
// charge becomes PAID and gains its receipt), and a history cached by an earlier visit would keep
// showing it open. The history key is a prefix: it covers every page.
export function invalidateBillingReads(
  queryClient: QueryClient,
  tenantId: string,
  { refetch = true }: InvalidateBillingReadsOptions = {},
): Promise<unknown> {
  // The default call is exactly the one every billing mutation always made; only the opt-out adds an option.
  const quiet = refetch ? {} : ({ refetchType: 'none' } as const);
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: billingSummaryKey(tenantId), ...quiet }),
    queryClient.invalidateQueries({ queryKey: ['billing', 'charges', tenantId], ...quiet }),
    // The plan's read-only reason and what is scheduled follow the subscription (a payment lifts
    // `PAST_DUE`, an identity save can lift the address block). Only the plan read itself: the quotes
    // of a selection being edited live under the same prefix and are not refreshed behind the screen.
    queryClient.invalidateQueries({ queryKey: billingPlanKey(tenantId), exact: true, ...quiet }),
  ]);
}
