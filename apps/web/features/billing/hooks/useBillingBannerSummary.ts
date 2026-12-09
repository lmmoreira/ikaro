import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/providers/tenant-provider';
import { billingSummaryQueryOptions } from './useBillingSummary';

// An hour: the banner mounts on every dashboard navigation between sections, and the billing page's
// own read (never fresh, `staleTime: 0`) must not turn each of them into a request. A status change is
// rare and a late banner is only cosmetic (suspension is enforced on the server at every navigation),
// while the day counts come from the clock, not from this read. A payment, a plan or an identity save
// marks the key stale (`invalidateBillingReads`), which a remount then refetches whatever this says,
// and a reload always reads again.
export const BANNER_STALE_MS = 3_600_000;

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
