'use client';

import type { BookingStatus } from '@ikaro/types';
import { useTranslations } from 'next-intl';
import { buildBookingTopbarBadge } from '@/features/booking/model/topbar-badge';
import { useTopbarBadge } from '@/shells/dashboard/components/use-topbar-badge';

// Shows the booking's status in the dashboard topbar while a booking page is mounted and clears it
// on unmount. A page that is not a booking route of its own (the "Reservas a resolver" reschedule)
// passes `null` and shows nothing. Returns a setter for the page whose booking changes status after
// an action (a reschedule that approves it, a completion) without its own props changing.
export function useBookingTopbarBadge(status: BookingStatus | null): (next: BookingStatus) => void {
  const t = useTranslations('dashboard.bookingDetail');
  const setBadge = useTopbarBadge(status === null ? null : buildBookingTopbarBadge(status, t));

  return (next) => {
    if (status !== null) {
      setBadge(buildBookingTopbarBadge(next, t));
    }
  };
}
