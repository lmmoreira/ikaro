'use client';

import { useCallback, useEffect } from 'react';
import { useDashboardTopbarStatus, type DashboardTopbarBadge } from './topbar-status-context';

// Shows a status badge in the dashboard topbar while the calling page is mounted and clears it when
// the page goes away. This is the one place the set-and-clear lifecycle lives: the topbar draws
// whatever the slot holds on any route, so a page that forgot to clear would leave its badge on the
// next one. `badge` is `null` while the page has nothing to show.
//
// Returns a setter for a page whose status changes after an action (a booking that was just
// completed) without its own props changing; the slot is cleared on unmount either way.
export function useTopbarBadge(
  badge: DashboardTopbarBadge | null,
): (next: DashboardTopbarBadge | null) => void {
  const setTopbarBadge = useDashboardTopbarStatus()?.setTopbarBadge;
  const label = badge?.label ?? null;
  const tone = badge?.tone ?? null;

  useEffect(() => {
    setTopbarBadge?.(label === null || tone === null ? null : { label, tone });
  }, [label, tone, setTopbarBadge]);

  useEffect(
    () => () => {
      setTopbarBadge?.(null);
    },
    [setTopbarBadge],
  );

  return useCallback(
    (next: DashboardTopbarBadge | null) => {
      setTopbarBadge?.(next);
    },
    [setTopbarBadge],
  );
}
