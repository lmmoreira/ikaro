'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import type { BookingStatus } from '@ikaro/types';
import { NavigationGuardProvider } from '@/shared/lib/unsaved-changes/navigation-guard-context';

interface CustomerTopbarStatusContextValue {
  readonly bookingStatus: BookingStatus | null;
  readonly setBookingStatus: (status: BookingStatus | null) => void;
  readonly backHrefOverride: string | null;
  readonly setBackHrefOverride: (href: string | null) => void;
  readonly backLabelOverride: string | null;
  readonly setBackLabelOverride: (label: string | null) => void;
  // A page that guards unsaved edits takes the back button over: the topbar then renders a button
  // that calls this instead of following `backHrefOverride`.
  readonly onBackOverride: (() => void) | null;
  readonly setOnBackOverride: (handler: (() => void) | null) => void;
}

interface CustomerTopbarStatusProviderProps {
  readonly children: React.ReactNode;
}

const CustomerTopbarStatusContext = createContext<CustomerTopbarStatusContextValue | null>(null);

export function CustomerTopbarStatusProvider({
  children,
}: CustomerTopbarStatusProviderProps): React.JSX.Element {
  const [bookingStatus, setBookingStatus] = useState<BookingStatus | null>(null);
  const [backHrefOverride, setBackHrefOverride] = useState<string | null>(null);
  const [backLabelOverride, setBackLabelOverride] = useState<string | null>(null);
  const [onBackOverride, setOnBackOverride] = useState<(() => void) | null>(null);
  const value = useMemo(
    () => ({
      bookingStatus,
      setBookingStatus,
      backHrefOverride,
      setBackHrefOverride,
      backLabelOverride,
      setBackLabelOverride,
      onBackOverride,
      setOnBackOverride,
    }),
    [backHrefOverride, backLabelOverride, bookingStatus, onBackOverride],
  );

  return (
    <CustomerTopbarStatusContext.Provider value={value}>
      <NavigationGuardProvider>{children}</NavigationGuardProvider>
    </CustomerTopbarStatusContext.Provider>
  );
}

export function useCustomerTopbarStatus(): CustomerTopbarStatusContextValue | null {
  return useContext(CustomerTopbarStatusContext);
}
