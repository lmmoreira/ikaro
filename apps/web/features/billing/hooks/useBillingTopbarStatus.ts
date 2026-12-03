import { useEffect } from 'react';
import type { BillingBadgeKey } from '../model/billing-view-model';

// What the page needs from the topbar status context, passed in by the component: a `hooks/` file
// may not import from a `components/` directory (ESLint, a type included), the same reason
// `useServiceEditSession` receives its listener. The component passes the context's setter, whose
// parameter is the shell's own union, so a badge the view-model adds and the shell lacks fails to
// compile at that call site.
export type BillingTopbarStatusListener = (status: BillingBadgeKey | null) => void;

// Shows the subscription status badge in the dashboard topbar while the ready page is mounted and
// clears it when the page goes away. `badge` is `null` while there is nothing to show.
export function useBillingTopbarStatus(
  badge: BillingBadgeKey | null,
  onStatusChange: BillingTopbarStatusListener | undefined,
): void {
  useEffect(() => {
    onStatusChange?.(badge);
    return () => onStatusChange?.(null);
  }, [badge, onStatusChange]);
}
