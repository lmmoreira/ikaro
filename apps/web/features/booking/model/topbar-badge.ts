import type { BookingStatus } from '@ikaro/types';
import type { BadgeTone } from '@/shared/components/ui/badge';
import { BOOKING_STATUS_TONE, buildBookingStatusLabels } from './booking-status';

interface TopbarBadge {
  readonly label: string;
  readonly tone: BadgeTone;
}

type BookingStatusTranslate = Parameters<typeof buildBookingStatusLabels>[0];

// The dashboard topbar's badge for a booking: its translated status and the tone it is drawn in.
// Both the server layout (the first paint) and the pages (a status that changes) build it here.
export function buildBookingTopbarBadge(
  status: BookingStatus,
  t: BookingStatusTranslate,
): TopbarBadge {
  return { label: buildBookingStatusLabels(t)[status], tone: BOOKING_STATUS_TONE[status] };
}

type ServiceStatusTranslate = (key: 'statusActive' | 'statusInactive') => string;

// The dashboard topbar's badge for a service: Ativo (green) or Inativo (slate).
export function buildServiceTopbarBadge(isActive: boolean, t: ServiceStatusTranslate): TopbarBadge {
  return isActive
    ? { label: t('statusActive'), tone: 'success' }
    : { label: t('statusInactive'), tone: 'slate' };
}
