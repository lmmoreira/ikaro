'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { BOOKING_STATUS, type StaffBookingDetailResponse } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Button } from '@/shared/components/ui/button';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { bookingNeedsDecision } from '@/features/booking/model/booking-decision';
import { BookingActionPanel } from './BookingActionPanel';
import { BookingDecisionPanel } from './BookingDecisionPanel';
import type { BookingDetailActionState } from '@/features/booking/model/booking-detail-state';

function PaneHeading({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <p className="text-sm font-semibold text-gray-900">{children}</p>;
}

function BackToAgendaButton({ backHref }: { readonly backHref: string }): React.JSX.Element {
  const commonT = useTranslations('common');

  return (
    <Button asChild className="w-full">
      <Link href={backHref}>{commonT('back')}</Link>
    </Button>
  );
}

// A terminal state has no actions of its own: the way back to the Agenda.
function BackToAgendaPane({
  backHref,
  feedback,
}: {
  readonly backHref: string;
  readonly feedback: FeedbackModel | null;
}): React.JSX.Element {
  const t = useTranslations('dashboard.bookingDetail');

  return (
    <ActionPane
      feedback={feedback}
      actions={
        <div className="space-y-3">
          <PaneHeading>{t('actionsSection')}</PaneHeading>
          <BackToAgendaButton backHref={backHref} />
        </div>
      }
      mobileActions={<BackToAgendaButton backHref={backHref} />}
    />
  );
}

// A pane that holds only the result of an action that just ran, for a role with no button; with no
// result either there is nothing to draw.
function ResultOnlyPane({
  feedback,
}: {
  readonly feedback: FeedbackModel | null;
}): React.JSX.Element | null {
  if (!feedback) return null;
  return <ActionPane feedback={feedback} actions={null} mobileActions={<></>} />;
}

// Outcomes of an action that has just run: nothing left to do here but go back.
const BACK_ONLY_ACTION_STATES: ReadonlySet<BookingDetailActionState> = new Set([
  'approved',
  'rejected',
  'corrected',
  'no-show',
]);

const TERMINAL_BOOKING_STATUSES: ReadonlySet<StaffBookingDetailResponse['status']> = new Set([
  BOOKING_STATUS.COMPLETED,
  BOOKING_STATUS.REJECTED,
  BOOKING_STATUS.CANCELLED,
]);

function SlotConflictPane({
  feedback,
  onBackWithoutApprove,
}: {
  readonly feedback: FeedbackModel | null;
  readonly onBackWithoutApprove: () => void;
}): React.JSX.Element {
  const t = useTranslations('dashboard.bookingDetail');
  const backButton = (
    <Button type="button" variant="ghost" className="w-full" onClick={onBackWithoutApprove}>
      {t('backWithoutApprove')}
    </Button>
  );

  return (
    <ActionPane
      feedback={feedback}
      actions={
        <div className="space-y-3">
          <PaneHeading>{t('actionsSection')}</PaneHeading>
          {backButton}
        </div>
      }
      mobileActions={backButton}
    />
  );
}

function CorrectNoShowPane({
  feedback,
  isSubmitting,
  onOpenCorrect,
}: {
  readonly feedback: FeedbackModel | null;
  readonly isSubmitting: boolean;
  readonly onOpenCorrect: () => void;
}): React.JSX.Element {
  const panelProps = {
    bookingStatus: BOOKING_STATUS.NO_SHOW,
    isSubmitting,
    onOpenCorrect,
  } as const;

  return (
    <ActionPane
      feedback={feedback}
      actions={<BookingActionPanel {...panelProps} />}
      mobileActions={<BookingActionPanel {...panelProps} compact />}
    />
  );
}

interface BookingDetailAsideCardProps {
  readonly actionState: BookingDetailActionState;
  readonly booking: StaffBookingDetailResponse;
  readonly backHref: string;
  // The failure of the action the user just took, shown under the buttons (TD57-S12).
  readonly feedback: FeedbackModel | null;
  // UC-074: the appointment's end time (tenant timezone) while it has not passed, else null.
  readonly noShowAvailableAt: string | null;
  readonly canCorrectNoShow: boolean;
  // M23-S46: a manager gets the decision panel on a booking with an open "Reservas a resolver" entry.
  readonly canDecide: boolean;
  // The booking as the server has it after a resolve from the decision panel.
  readonly onBookingRefreshed: (fresh: StaffBookingDetailResponse) => void;
  readonly onOpenNoShow: () => void;
  readonly onOpenCorrectNoShow: () => void;
  readonly onBackWithoutApprove: () => void;
  readonly onOpenComplete: () => void;
  readonly onOpenReschedule: () => void;
  readonly onOpenCancel: () => void;
  readonly onApprove: () => void;
  readonly onOpenReject: () => void;
  readonly onOpenRequestInfo: () => void;
}

// Extracted from BookingDetailPage (TD37-S5A) — the aside action card is a self-contained
// switch over actionState/booking.status, unrelated to the main banner or sheets around it.
// Every branch renders through the shared `ActionPane` (sticky on desktop, fixed bar on mobile).
export function BookingDetailAsideCard({
  actionState,
  booking,
  backHref,
  feedback,
  noShowAvailableAt,
  canCorrectNoShow,
  canDecide,
  onBookingRefreshed,
  onOpenNoShow,
  onOpenCorrectNoShow,
  onBackWithoutApprove,
  onOpenComplete,
  onOpenReschedule,
  onOpenCancel,
  onApprove,
  onOpenReject,
  onOpenRequestInfo,
}: BookingDetailAsideCardProps): React.JSX.Element | null {
  const isSubmitting = actionState === 'submitting';

  if (BACK_ONLY_ACTION_STATES.has(actionState)) {
    return <BackToAgendaPane backHref={backHref} feedback={feedback} />;
  }

  if (actionState === 'slot-conflict') {
    return <SlotConflictPane feedback={feedback} onBackWithoutApprove={onBackWithoutApprove} />;
  }

  // M23-S46: while the booking has an open "Reservas a resolver" entry none of its normal actions
  // show — a manager gets the decision panel (the worklist's own actions, for this booking), STAFF
  // gets nothing (the banner tells them to ask a manager).
  if (bookingNeedsDecision(booking)) {
    return canDecide ? (
      <BookingDecisionPanel booking={booking} onBookingRefreshed={onBookingRefreshed} />
    ) : (
      <ResultOnlyPane feedback={feedback} />
    );
  }

  if (booking.status === BOOKING_STATUS.APPROVED) {
    const approvedProps = {
      bookingStatus: BOOKING_STATUS.APPROVED,
      isSubmitting,
      onOpenComplete,
      onOpenReschedule,
      onOpenCancel,
      onOpenNoShow,
      noShowAvailableAt,
    } as const;

    return (
      <ActionPane
        feedback={feedback}
        actions={<BookingActionPanel {...approvedProps} />}
        mobileActions={<BookingActionPanel {...approvedProps} compact />}
      />
    );
  }

  if (booking.status === BOOKING_STATUS.NO_SHOW) {
    // STAFF cannot correct a no-show: nothing to press, so no pane (unless a result is showing).
    return canCorrectNoShow ? (
      <CorrectNoShowPane
        feedback={feedback}
        isSubmitting={isSubmitting}
        onOpenCorrect={onOpenCorrectNoShow}
      />
    ) : (
      <ResultOnlyPane feedback={feedback} />
    );
  }

  // A cancelled or terminal booking has no actions of its own: just the way back to the Agenda.
  if (actionState === 'cancelled' || TERMINAL_BOOKING_STATUSES.has(booking.status)) {
    return <BackToAgendaPane backHref={backHref} feedback={feedback} />;
  }

  const triageProps = {
    bookingStatus:
      booking.status === BOOKING_STATUS.INFO_REQUESTED
        ? BOOKING_STATUS.INFO_REQUESTED
        : BOOKING_STATUS.PENDING,
    isSubmitting,
    onApprove,
    onOpenReject,
    onOpenRequestInfo,
  } as const;

  return (
    <ActionPane
      feedback={feedback}
      actions={<BookingActionPanel {...triageProps} />}
      mobileActions={<BookingActionPanel {...triageProps} compact />}
    />
  );
}
