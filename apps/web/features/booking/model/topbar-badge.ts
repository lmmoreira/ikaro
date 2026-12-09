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

type ServiceStatusKey = 'statusActive' | 'statusInactive';
type ServiceStatusTranslate = (key: ServiceStatusKey) => string;

// Ativo (green) or Inativo (slate), looked up by the service's `isActive` rather than branched on.
const SERVICE_TOPBAR_BADGE: Record<`${boolean}`, { labelKey: ServiceStatusKey; tone: BadgeTone }> =
  {
    true: { labelKey: 'statusActive', tone: 'success' },
    false: { labelKey: 'statusInactive', tone: 'slate' },
  };

// The dashboard topbar's badge for a service.
export function buildServiceTopbarBadge(isActive: boolean, t: ServiceStatusTranslate): TopbarBadge {
  const { labelKey, tone } = SERVICE_TOPBAR_BADGE[`${isActive}`];

  return { label: t(labelKey), tone };
}
