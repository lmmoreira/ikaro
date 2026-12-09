'use client';

import type { BookingStatus } from '@ikaro/types';
import { useTranslations } from 'next-intl';
import { buildBookingTopbarBadge } from '@/features/booking/model/topbar-badge';
import { useTopbarBadge } from '@/shells/dashboard/components/use-topbar-badge';

// Shows the booking's status in the dashboard topbar while a booking page is mounted and clears it
// on unmount. Returns a setter for the page whose booking changes status after an action (a
// reschedule that approves it, a completion) without its own props changing.
export function useBookingTopbarBadge(status: BookingStatus): (next: BookingStatus) => void {
  const t = useTranslations('dashboard.bookingDetail');
  const setBadge = useTopbarBadge(buildBookingTopbarBadge(status, t));

  return (next) => setBadge(buildBookingTopbarBadge(next, t));
}
