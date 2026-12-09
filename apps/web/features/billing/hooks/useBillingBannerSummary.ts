import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/providers/tenant-provider';
import { billingSummaryQueryOptions } from './useBillingSummary';

// A minute: the banner mounts on every dashboard navigation between sections, and the billing page's
// own read (never fresh, `staleTime: 0`) must not turn each of them into a request. A payment, a plan
// or an identity save marks the key stale (`invalidateBillingReads`), which a remount then refetches
// whatever this says.
export const BANNER_STALE_MS = 60_000;

// The summary the banner reads: the billing area's one key, observed with the banner's own freshness.
// A failed read never retries (the banner fails silent), and the answer it already holds stays.
export function useBillingBannerSummary() {
  const { tenantId } = useTenant();
  return useQuery({
    ...billingSummaryQueryOptions(tenantId),
    staleTime: BANNER_STALE_MS,
    retry: false,
  });
}
