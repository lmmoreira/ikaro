import { BOOKING_STATUS, type BookingStatus } from '@ikaro/types';
import type { BadgeTone } from '@/shared/components/ui/badge';

type BookingStatusTranslationKey =
  | 'statusPending'
  | 'statusInfoRequested'
  | 'statusApproved'
  | 'statusRejected'
  | 'statusCancelled'
  | 'statusCompleted'
  | 'statusNoShow';

type TranslateFn = (key: BookingStatusTranslationKey) => string;

export const BOOKING_STATUS_CLASSES: Record<BookingStatus, string> = {
  [BOOKING_STATUS.PENDING]: 'bg-yellow-100 text-yellow-800',
  [BOOKING_STATUS.INFO_REQUESTED]: 'bg-blue-100 text-blue-800',
  [BOOKING_STATUS.APPROVED]: 'bg-green-100 text-green-800',
  [BOOKING_STATUS.REJECTED]: 'bg-red-100 text-red-800',
  [BOOKING_STATUS.CANCELLED]: 'bg-gray-100 text-gray-600',
  [BOOKING_STATUS.COMPLETED]: 'bg-slate-100 text-slate-600',
  [BOOKING_STATUS.NO_SHOW]: 'bg-violet-100 text-violet-800',
};

// The same colours as `BOOKING_STATUS_CLASSES`, named as a `ui/badge` tone, for a chip that takes a
// tone (the dashboard topbar). `booking-status.spec.ts` pins the two maps to each other.
export const BOOKING_STATUS_TONE: Record<BookingStatus, BadgeTone> = {
  [BOOKING_STATUS.PENDING]: 'yellow',
  [BOOKING_STATUS.INFO_REQUESTED]: 'info',
  [BOOKING_STATUS.APPROVED]: 'success',
  [BOOKING_STATUS.REJECTED]: 'red',
  [BOOKING_STATUS.CANCELLED]: 'neutral',
  [BOOKING_STATUS.COMPLETED]: 'slate',
  [BOOKING_STATUS.NO_SHOW]: 'violet',
};

export const SCHEDULE_BOOKING_TIMELINE_CLASSES: Record<BookingStatus, string> = {
  [BOOKING_STATUS.PENDING]: 'bg-yellow-50 text-yellow-950',
  [BOOKING_STATUS.INFO_REQUESTED]: 'bg-blue-50 text-blue-950',
  [BOOKING_STATUS.APPROVED]: 'bg-green-50 text-green-950',
  [BOOKING_STATUS.REJECTED]: 'bg-red-50 text-red-950',
  [BOOKING_STATUS.CANCELLED]: 'bg-gray-100 text-gray-700',
  [BOOKING_STATUS.COMPLETED]: 'bg-slate-100 text-slate-700',
  [BOOKING_STATUS.NO_SHOW]: 'bg-violet-50 text-violet-950',
};

export const SCHEDULE_BOOKING_STATUS_DEFAULT: readonly BookingStatus[] = [
  BOOKING_STATUS.INFO_REQUESTED,
  BOOKING_STATUS.APPROVED,
  BOOKING_STATUS.REJECTED,
  BOOKING_STATUS.CANCELLED,
  BOOKING_STATUS.COMPLETED,
  BOOKING_STATUS.NO_SHOW,
];

export const SCHEDULE_BOOKING_STATUS_OPTIONS: readonly BookingStatus[] = [
  BOOKING_STATUS.PENDING,
  ...SCHEDULE_BOOKING_STATUS_DEFAULT,
];

export const SCHEDULE_BOOKING_STATUS_FILTER = SCHEDULE_BOOKING_STATUS_DEFAULT.join(',');
export const SCHEDULE_BOOKING_STATUS_ALL = SCHEDULE_BOOKING_STATUS_OPTIONS.join(',');

export function buildBookingStatusLabels(t: TranslateFn): Record<BookingStatus, string> {
  return {
    [BOOKING_STATUS.PENDING]: t('statusPending'),
    [BOOKING_STATUS.INFO_REQUESTED]: t('statusInfoRequested'),
    [BOOKING_STATUS.APPROVED]: t('statusApproved'),
    [BOOKING_STATUS.REJECTED]: t('statusRejected'),
    [BOOKING_STATUS.CANCELLED]: t('statusCancelled'),
    [BOOKING_STATUS.COMPLETED]: t('statusCompleted'),
    [BOOKING_STATUS.NO_SHOW]: t('statusNoShow'),
  };
}
