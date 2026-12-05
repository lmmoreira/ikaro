import { useQuery } from '@tanstack/react-query';
import type { BillingPlanPreviewResponse, BillingPlanSelectionRequest } from '@ikaro/types';
import { previewBillingPlan } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { useDebouncedValue } from '@/shared/lib/timing/use-debounced-value';
import { isRetryablePlanFailure } from '../model/plan-errors';

export const PLAN_PREVIEW_DEBOUNCE_MS = 300;

// The quote of the selection being edited (UC-136). `body` is null when there is nothing worth
// quoting: the selection equals the baseline, or it is one the page already knows the server refuses
// (empty, an unmet dependency). The body is debounced, so a run of toggles asks once, and the request
// carries the query's abort signal, so a quote for a selection that has since changed never lands.
//
// `planKey` identifies the plan the quote was asked over: the server prices a selection against the
// current subscription, so the same items over another plan are another question.
//
// There is no placeholder: the previous selection's total or date is never shown for the current one.
// `quote` is the answer for exactly `body`, and `null` while it is being fetched, was refused, or
// there is nothing to quote; the debounce lags the edit, so while the body and its debounced copy
// differ the answer still belongs to an older selection and `quote` stays `null`. A failed fetch never
// leaves an answer behind either: only a successful, settled fetch of this selection is a quote.
export function usePlanPreview(body: BillingPlanSelectionRequest | null, planKey: string) {
  const { tenantId } = useTenant();
  const debounced = useDebouncedValue(body, PLAN_PREVIEW_DEBOUNCE_MS);
  const key = debounced === null ? null : JSON.stringify(debounced.items);
  const query = useQuery({
    queryKey: ['billing', 'plan', tenantId, 'preview', planKey, key],
    queryFn: ({ signal }) => previewBillingPlan(debounced as BillingPlanSelectionRequest, signal),
    enabled: debounced !== null,
    staleTime: 0,
    // A quote is a live price asked for the selection on screen: it is not refreshed behind the screen.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: (count, error) => count < 1 && isRetryablePlanFailure(error),
  });
  const settled =
    body === null ? debounced === null : debounced !== null && key === JSON.stringify(body.items);
  const quote: BillingPlanPreviewResponse | null =
    settled && body !== null && query.isSuccess && !query.isFetching ? query.data : null;
  return {
    quote,
    // A quote is on its way for the current selection (the debounce has not fired, or the call is out).
    isLoading: body !== null && quote === null && !(settled && query.isError),
    error: settled && body !== null && query.isError ? query.error : null,
    refetch: query.refetch,
  };
}
