'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import type { BadgeTone } from '@/shared/components/ui/badge';
import { NavigationGuardProvider } from '@/shared/lib/unsaved-changes/navigation-guard-context';

// The status badge at the right of the topbar: a label the page has already translated and the
// tone it is drawn in. The shell knows no feature's status vocabulary.
export interface DashboardTopbarBadge {
  readonly label: string;
  readonly tone: BadgeTone;
}

interface DashboardTopbarStatusContextValue {
  readonly topbarBadge: DashboardTopbarBadge | null;
  readonly setTopbarBadge: (badge: DashboardTopbarBadge | null) => void;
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
  // The badge a layout seeds on the server so the first paint already has it.
  readonly initialTopbarBadge?: DashboardTopbarBadge | null;
  readonly children: React.ReactNode;
}

const DashboardTopbarStatusContext = createContext<DashboardTopbarStatusContextValue | null>(null);

export function DashboardTopbarStatusProvider({
  initialTopbarBadge = null,
  children,
}: DashboardTopbarStatusProviderProps): React.JSX.Element {
  const [topbarBadge, setTopbarBadge] = useState<DashboardTopbarBadge | null>(initialTopbarBadge);
  const [backHrefOverride, setBackHrefOverride] = useState<string | null>(null);
  const [backLabelOverride, setBackLabelOverride] = useState<string | null>(null);
  const [pageTitleOverride, setPageTitleOverride] = useState<string | null>(null);
  const [onBackOverride, setOnBackOverride] = useState<(() => void) | null>(null);
  const value = useMemo(
    () => ({
      topbarBadge,
      setTopbarBadge,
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
      topbarBadge,
      setBackHrefOverride,
      setBackLabelOverride,
      setOnBackOverride,
      setPageTitleOverride,
      setTopbarBadge,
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
