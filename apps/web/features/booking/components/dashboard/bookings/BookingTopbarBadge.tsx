'use client';

import type { BookingStatus } from '@ikaro/types';
import { useTranslations } from 'next-intl';
import {
  BOOKING_STATUS_TONE,
  buildBookingStatusLabels,
} from '@/features/booking/model/booking-status';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';

interface BookingTopbarBadgeProps {
  readonly status: BookingStatus;
}

// The booking's status in the dashboard topbar: its translated label in the tone the status has
// everywhere else a booking status is drawn.
export function BookingTopbarBadge({ status }: BookingTopbarBadgeProps): React.JSX.Element {
  const t = useTranslations('dashboard.bookingDetail');

  return (
    <TopbarStatusBadge
      label={buildBookingStatusLabels(t)[status]}
      tone={BOOKING_STATUS_TONE[status]}
    />
  );
}
