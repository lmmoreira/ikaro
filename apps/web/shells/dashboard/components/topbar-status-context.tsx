'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import { NavigationGuardProvider } from '@/shared/lib/unsaved-changes/navigation-guard-context';

interface DashboardTopbarStatusContextValue {
  // The node at the right of the topbar a page's status badge is drawn into (`TopbarStatusBadge`).
  // The shell knows no feature's status vocabulary: it only offers the place.
  readonly badgeSlot: HTMLElement | null;
  readonly setBadgeSlot: (node: HTMLElement | null) => void;
  readonly backHrefOverride: string | null;
  readonly setBackHrefOverride: (href: string | null) => void;
  readonly backLabelOverride: string | null;
  readonly setBackLabelOverride: (label: string | null) => void;
  readonly pageTitleOverride: string | null;
  readonly setPageTitleOverride: (title: string | null) => void;
  // For back-navigation that isn't a real route (e.g. a client-side view swap within an
  // already-mounted page) — takes precedence over backHrefOverride when both are set, since a
  // Link to the current URL wouldn't trigger anything.
  readonly onBackOverride: (() => void) | null;
  readonly setOnBackOverride: (fn: (() => void) | null) => void;
}

export interface DashboardTopbarStatusProviderProps {
  readonly children: React.ReactNode;
}

const DashboardTopbarStatusContext = createContext<DashboardTopbarStatusContextValue | null>(null);

export function DashboardTopbarStatusProvider({
  children,
}: DashboardTopbarStatusProviderProps): React.JSX.Element {
  const [badgeSlot, setBadgeSlot] = useState<HTMLElement | null>(null);
  const [backHrefOverride, setBackHrefOverride] = useState<string | null>(null);
  const [backLabelOverride, setBackLabelOverride] = useState<string | null>(null);
  const [pageTitleOverride, setPageTitleOverride] = useState<string | null>(null);
  const [onBackOverride, setOnBackOverride] = useState<(() => void) | null>(null);
  const value = useMemo(
    () => ({
      badgeSlot,
      setBadgeSlot,
      backHrefOverride,
      setBackHrefOverride,
      backLabelOverride,
      setBackLabelOverride,
      pageTitleOverride,
      setPageTitleOverride,
      onBackOverride,
      setOnBackOverride,
    }),
    [
      backHrefOverride,
      backLabelOverride,
      onBackOverride,
      pageTitleOverride,
      badgeSlot,
      setBackHrefOverride,
      setBackLabelOverride,
      setOnBackOverride,
      setPageTitleOverride,
      setBadgeSlot,
    ],
  );

  return (
    <DashboardTopbarStatusContext.Provider value={value}>
      {/* The interceptor slot lives beside the topbar status, above both the shell and the page,
          so the four layouts that mount this provider need no change. */}
      <NavigationGuardProvider>{children}</NavigationGuardProvider>
    </DashboardTopbarStatusContext.Provider>
  );
}

export function useDashboardTopbarStatus(): DashboardTopbarStatusContextValue | null {
  return useContext(DashboardTopbarStatusContext);
}
