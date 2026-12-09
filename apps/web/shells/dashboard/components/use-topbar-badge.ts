'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useDashboardTopbarStatus, type DashboardTopbarBadge } from './topbar-status-context';

// Shows a status badge in the dashboard topbar while the calling page is mounted and clears it when
// the page goes away. This is the one place the set-and-clear lifecycle lives: the topbar draws
// whatever the slot holds on any route, so a page that forgot to clear would leave its badge on the
// next one. `badge` is `null` while the page has nothing to show.
//
// Returns a setter for a page whose status changes after an action (a booking that was just
// completed) without its own props changing. The slot is cleared on unmount either way, and the
// setter does nothing once the page is gone: a request that settles after the user navigated away
// must not put its badge on the next page.
export function useTopbarBadge(
  badge: DashboardTopbarBadge | null,
): (next: DashboardTopbarBadge | null) => void {
  const setTopbarBadge = useDashboardTopbarStatus()?.setTopbarBadge;
  const label = badge?.label ?? null;
  const tone = badge?.tone ?? null;
  const mounted = useRef(false);

  useEffect(() => {
    setTopbarBadge?.(label === null || tone === null ? null : { label, tone });
  }, [label, tone, setTopbarBadge]);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      setTopbarBadge?.(null);
    };
  }, [setTopbarBadge]);

  return useCallback(
    (next: DashboardTopbarBadge | null) => {
      if (mounted.current) {
        setTopbarBadge?.(next);
      }
    },
    [setTopbarBadge],
  );
}
