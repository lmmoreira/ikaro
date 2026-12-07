import { BOOKING_STATUS, type StaffBookingDetailResponse } from '@ikaro/types';
import { bookingNeedsDecision } from './booking-decision';
import type { BookingDetailActionState } from './booking-detail-state';

interface BookingDetailPaneInput {
  readonly actionState: BookingDetailActionState;
  readonly booking: Pick<StaffBookingDetailResponse, 'hasOpenException' | 'status'>;
  readonly canDecide: boolean;
  readonly canCorrectNoShow: boolean;
  // The result of the action the user just took: a pane that holds only it is still a pane.
  readonly hasFeedback: boolean;
}

// Whether the booking detail has anything to put in its action pane: a button or an action result.
// The pane holds nothing else (no caption), so a state with neither draws no pane, no 22rem column
// and no room for the mobile bar (TD75-S06; the same decision as Billing's `hasPaneContent`).
// The branches follow `BookingDetailAsideCard`, in the same order.
export function hasBookingDetailPane({
  actionState,
  booking,
  canDecide,
  canCorrectNoShow,
  hasFeedback,
}: BookingDetailPaneInput): boolean {
  if (
    actionState === 'approved' ||
    actionState === 'rejected' ||
    actionState === 'corrected' ||
    actionState === 'no-show' ||
    actionState === 'slot-conflict'
  ) {
    return true;
  }

  // STAFF cannot decide: the page banner tells them to ask a manager, there is nothing to press.
  if (bookingNeedsDecision(booking)) return canDecide || hasFeedback;

  // Only a manager can correct a no-show; for STAFF the pane would hold nothing.
  if (booking.status === BOOKING_STATUS.NO_SHOW) return canCorrectNoShow || hasFeedback;

  return true;
}
