'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import type { BookingStatus, StaffRole } from '@ikaro/types';
import { NavigationGuardProvider } from '@/shared/lib/unsaved-changes/navigation-guard-context';

export type DashboardServiceStatus = 'ACTIVE' | 'INACTIVE';

// The subscription status the billing page shows in the topbar. Declared here, not imported from
// `features/billing`, so the shell depends on no feature; the billing hook's listener is typed with
// it, so a status the billing view-model adds and this union lacks fails to compile.
export type DashboardBillingStatus =
  'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELING' | 'EXEMPT';

interface DashboardTopbarStatusContextValue {
  readonly bookingStatus: BookingStatus | null;
  readonly setBookingStatus: (status: BookingStatus | null) => void;
  readonly serviceStatus: DashboardServiceStatus | null;
  readonly setServiceStatus: (status: DashboardServiceStatus | null) => void;
  readonly staffRoleStatus: StaffRole | null;
  readonly setStaffRoleStatus: (status: StaffRole | null) => void;
  readonly billingStatus: DashboardBillingStatus | null;
  readonly setBillingStatus: (status: DashboardBillingStatus | null) => void;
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
  readonly initialBookingStatus?: BookingStatus | null;
  readonly initialServiceStatus?: DashboardServiceStatus | null;
  readonly initialStaffRoleStatus?: StaffRole | null;
  readonly initialBillingStatus?: DashboardBillingStatus | null;
  readonly children: React.ReactNode;
}

const DashboardTopbarStatusContext = createContext<DashboardTopbarStatusContextValue | null>(null);

export function DashboardTopbarStatusProvider({
  initialBookingStatus = null,
  initialServiceStatus = null,
  initialStaffRoleStatus = null,
  initialBillingStatus = null,
  children,
}: DashboardTopbarStatusProviderProps): React.JSX.Element {
  const [bookingStatus, setBookingStatus] = useState<BookingStatus | null>(initialBookingStatus);
  const [serviceStatus, setServiceStatus] = useState<DashboardServiceStatus | null>(
    initialServiceStatus,
  );
  const [staffRoleStatus, setStaffRoleStatus] = useState<StaffRole | null>(initialStaffRoleStatus);
  const [billingStatus, setBillingStatus] = useState<DashboardBillingStatus | null>(
    initialBillingStatus,
  );
  const [backHrefOverride, setBackHrefOverride] = useState<string | null>(null);
  const [backLabelOverride, setBackLabelOverride] = useState<string | null>(null);
  const [pageTitleOverride, setPageTitleOverride] = useState<string | null>(null);
  const [onBackOverride, setOnBackOverride] = useState<(() => void) | null>(null);
  const value = useMemo(
    () => ({
      bookingStatus,
      setBookingStatus,
      serviceStatus,
      setServiceStatus,
      staffRoleStatus,
      setStaffRoleStatus,
      billingStatus,
      setBillingStatus,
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
      billingStatus,
      bookingStatus,
      onBackOverride,
      pageTitleOverride,
      serviceStatus,
      staffRoleStatus,
      setBillingStatus,
      setBookingStatus,
      setBackHrefOverride,
      setBackLabelOverride,
      setOnBackOverride,
      setPageTitleOverride,
      setServiceStatus,
      setStaffRoleStatus,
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
