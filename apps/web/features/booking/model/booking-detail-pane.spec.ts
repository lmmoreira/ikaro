import { BOOKING_STATUS } from '@ikaro/types';
import { hasBookingDetailPane } from './booking-detail-pane';
import type { BookingDetailActionState } from './booking-detail-state';

type Status = (typeof BOOKING_STATUS)[keyof typeof BOOKING_STATUS];

function pane(
  overrides: Partial<{
    actionState: BookingDetailActionState;
    status: Status;
    hasOpenException: boolean;
    canDecide: boolean;
    canCorrectNoShow: boolean;
    hasFeedback: boolean;
  }> = {},
): boolean {
  const o = {
    actionState: 'idle' as BookingDetailActionState,
    status: BOOKING_STATUS.APPROVED as Status,
    hasOpenException: false,
    canDecide: false,
    canCorrectNoShow: false,
    hasFeedback: false,
    ...overrides,
  };
  return hasBookingDetailPane({
    actionState: o.actionState,
    booking: { status: o.status, hasOpenException: o.hasOpenException },
    canDecide: o.canDecide,
    canCorrectNoShow: o.canCorrectNoShow,
    hasFeedback: o.hasFeedback,
  });
}

describe('hasBookingDetailPane', () => {
  it.each([
    BOOKING_STATUS.PENDING,
    BOOKING_STATUS.INFO_REQUESTED,
    BOOKING_STATUS.APPROVED,
    BOOKING_STATUS.COMPLETED,
    BOOKING_STATUS.REJECTED,
    BOOKING_STATUS.CANCELLED,
  ])('has a pane for a %s booking with its own buttons', (status) => {
    expect(pane({ status })).toBe(true);
  });

  it.each(['approved', 'rejected', 'corrected', 'no-show', 'slot-conflict'] as const)(
    'has a pane in the %s outcome state (the way back)',
    (actionState) => {
      expect(pane({ actionState, status: BOOKING_STATUS.NO_SHOW })).toBe(true);
    },
  );

  it('has a pane for a MANAGER on a NO_SHOW booking (the correction button)', () => {
    expect(pane({ status: BOOKING_STATUS.NO_SHOW, canCorrectNoShow: true })).toBe(true);
  });

  it('has no pane for STAFF on a NO_SHOW booking with nothing to show', () => {
    expect(pane({ status: BOOKING_STATUS.NO_SHOW, canCorrectNoShow: false })).toBe(false);
  });

  it('keeps the pane for STAFF on a NO_SHOW booking while an action result is shown', () => {
    expect(
      pane({ status: BOOKING_STATUS.NO_SHOW, canCorrectNoShow: false, hasFeedback: true }),
    ).toBe(true);
  });

  it('has a pane for a MANAGER on a booking with an open exception (the decision panel)', () => {
    expect(pane({ hasOpenException: true, canDecide: true })).toBe(true);
  });

  it('has no pane for STAFF on a booking with an open exception', () => {
    expect(pane({ hasOpenException: true, canDecide: false })).toBe(false);
  });

  it('keeps the pane for STAFF on a booking with an open exception while a result is shown', () => {
    expect(pane({ hasOpenException: true, canDecide: false, hasFeedback: true })).toBe(true);
  });

  it('ignores an open exception on a booking that is no longer a live commitment', () => {
    expect(pane({ status: BOOKING_STATUS.CANCELLED, hasOpenException: true })).toBe(true);
  });
});
