'use client';

import { useEffect } from 'react';

// The topbar setter this hook drives. The page passes the dashboard topbar context's value (it
// satisfies this shape), so the hook never imports from a components/ directory.
export interface BookingDetailTopbarHandle {
  readonly setBackHrefOverride?: (href: string | null) => void;
}

// Keeps the dashboard topbar's back link in step with the booking detail page and clears it when
// the page unmounts (extracted from BookingDetailPage for the file-length cap). The status badge is
// `useBookingTopbarBadge`'s.
export function useBookingDetailTopbarSync(
  returnTo: string | null,
  topbar: BookingDetailTopbarHandle | null,
): void {
  const setBackHrefOverride = topbar?.setBackHrefOverride;

  useEffect(() => {
    setBackHrefOverride?.(returnTo);
    return () => {
      setBackHrefOverride?.(null);
    };
  }, [returnTo, setBackHrefOverride]);
}
