import { describe, expect, it } from 'vitest';
import { BOOKING_STATUS } from '@ikaro/types';
import {
  BOOKING_STATUS_TONE,
  SCHEDULE_BOOKING_STATUS_ALL,
  SCHEDULE_BOOKING_STATUS_DEFAULT,
  SCHEDULE_BOOKING_STATUS_FILTER,
  SCHEDULE_BOOKING_TIMELINE_CLASSES,
  buildBookingStatusLabels,
} from './booking-status';

describe('booking-status model', () => {
  it('styles and labels every status, including NO_SHOW', () => {
    const labels = buildBookingStatusLabels((key) => key);

    for (const status of Object.values(BOOKING_STATUS)) {
      expect(BOOKING_STATUS_TONE[status]).toBeTruthy();
      expect(SCHEDULE_BOOKING_TIMELINE_CLASSES[status]).toBeTruthy();
      expect(labels[status]).toBeTruthy();
    }
    expect(labels[BOOKING_STATUS.NO_SHOW]).toBe('statusNoShow');
  });

  // Written out, not read from another map: a status that changes tone is a product decision.
  it.each([
    [BOOKING_STATUS.PENDING, 'yellow'],
    [BOOKING_STATUS.INFO_REQUESTED, 'info'],
    [BOOKING_STATUS.APPROVED, 'success'],
    [BOOKING_STATUS.REJECTED, 'red'],
    [BOOKING_STATUS.CANCELLED, 'neutral'],
    [BOOKING_STATUS.COMPLETED, 'slate'],
    [BOOKING_STATUS.NO_SHOW, 'violet'],
  ] as const)('shows %s with the %s badge tone', (status, tone) => {
    expect(BOOKING_STATUS_TONE[status]).toBe(tone);
  });

  it('keeps NO_SHOW bookings visible in the default schedule status filter', () => {
    expect(SCHEDULE_BOOKING_STATUS_DEFAULT).toContain(BOOKING_STATUS.NO_SHOW);
    expect(SCHEDULE_BOOKING_STATUS_FILTER.split(',')).toContain('NO_SHOW');
    expect(SCHEDULE_BOOKING_STATUS_ALL.split(',')).toContain('NO_SHOW');
  });
});
