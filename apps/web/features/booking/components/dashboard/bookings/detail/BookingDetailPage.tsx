'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { type SlotConflictSuggestion, type StaffBookingDetailResponse } from '@ikaro/types';
import { Badge } from '@/shared/components/ui/badge';
import { cn } from '@/shared/utils/cn';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useApproveBooking } from '@/features/booking/hooks/useBookingMutations';
import { useBookingPaneFeedback } from '@/features/booking/hooks/useBookingPaneFeedback';
import { useInitialSlotSuggestions } from '@/features/booking/hooks/useInitialSlotSuggestions';
import { useNoShowAvailability } from '@/features/booking/hooks/useNoShowAvailability';
import { buildApproveHandler } from '@/features/booking/model/booking-approve-action';
import { buildBookingSheetOutcomes } from '@/features/booking/model/booking-sheet-outcomes';
import { buildNoShowOutcomeHandlers } from '@/features/booking/model/booking-no-show-actions';
import {
  hasNoShowHistory,
  resolveCorrectionPoints,
} from '@/features/booking/model/booking-no-show';
import { useTenant } from '@/providers/tenant-provider';
import { useDashboardTopbarStatus } from '@/shells/dashboard/components/topbar-status-context';
import { hasBookingDetailPane } from '@/features/booking/model/booking-detail-pane';
import { BookingStatusHistory } from './BookingStatusHistory';
import {
  bookingNeedsDecision,
  buildBookingRefreshedHandler,
} from '@/features/booking/model/booking-decision';
import type {
  BookingDetailActionState,
  BookingDetailSheetState,
} from '@/features/booking/model/booking-detail-state';
import { BookingDecisionBanner } from './BookingDecisionBanner';
import { BookingDetailAsideCard } from './BookingDetailAsideCard';
import { BookingDetailMain } from './BookingDetailMain';
import { BookingDetailMainBanner } from './BookingDetailMainBanner';
import { BookingDetailSheets } from './BookingDetailSheets';
import { SlotConflictAlert } from '../reschedule/SlotConflictAlert';
import { BookingTopbarBadge } from '../BookingTopbarBadge';
import {
  BOOKING_STATUS_CLASSES,
  buildBookingStatusLabels,
} from '@/features/booking/model/booking-status';
import { appendReturnTo } from '@/features/booking/model/booking-navigation';
import { useBookingDetailTopbarSync } from '@/features/booking/hooks/useBookingDetailTopbarSync';

type ActionState = BookingDetailActionState;
type SheetState = BookingDetailSheetState;

interface BookingDetailPageProps {
  readonly booking: StaffBookingDetailResponse;
  readonly tenantSlug: string;
  readonly showHeaderStatusBadge?: boolean;
  readonly initialActionState?: ActionState;
  // The refusal's code when the queue sent the approver here after a 409 (`?reason=`).
  readonly initialConflictCode?: string;
  readonly returnTo?: string | null;
}

function buildApprovedRangeLabel(
  scheduledAt: string,
  totalDurationMins: number,
  formatTime: (date: Date) => string,
): string {
  const start = new Date(scheduledAt);
  const end = new Date(start.getTime() + totalDurationMins * 60_000);
  return `${formatTime(start)}–${formatTime(end)}`;
}

export function BookingDetailPage({
  booking: initialBooking,
  tenantSlug,
  showHeaderStatusBadge = true,
  initialActionState = 'idle',
  initialConflictCode,
  returnTo = null,
}: BookingDetailPageProps): React.JSX.Element {
  const t = useTranslations('dashboard.bookingDetail');
  const locale = useResolvedLocale();
  const { formatTime } = useFormatting();
  const router = useRouter();
  const [booking, setBooking] = useState(initialBooking);
  const [actionState, setActionState] = useState<ActionState>(initialActionState);
  const [sheetState, setSheetState] = useState<SheetState>(null);
  const [slotSuggestions, setSlotSuggestions] = useState<readonly SlotConflictSuggestion[]>([]);
  const [isLoadingSlotSuggestions, setIsLoadingSlotSuggestions] = useState(
    initialActionState === 'slot-conflict',
  );
  // TD57-S12: a failed action reports under the buttons of the action pane, never in a card at the top.
  const { paneFeedback, setInlineError } = useBookingPaneFeedback(actionState, setSheetState);
  const [conflictCode, setConflictCode] = useState<string | undefined>(initialConflictCode);
  const approveBookingMutation = useApproveBooking();
  const { role } = useTenant();
  const { noShowAvailableAt, noShowEndLabel } = useNoShowAvailability(booking);
  const correctionPoints = resolveCorrectionPoints(booking);
  const sheetOutcomes = buildBookingSheetOutcomes({ setBooking, setActionState, setSheetState });
  const noShowOutcome = buildNoShowOutcomeHandlers({
    bookingId: booking.bookingId,
    setBooking,
    setActionState,
    setSheetState,
  });
  useBookingDetailTopbarSync(returnTo, useDashboardTopbarStatus());
  const backHref = returnTo ?? '/dashboard/bookings';
  // A state with no button and no result draws no pane, so the page drops the 22rem column and the
  // room kept for the mobile bar (the same decision the aside card makes, from one predicate).
  const hasPane = hasBookingDetailPane({
    actionState,
    booking,
    canDecide: role === 'MANAGER',
    canCorrectNoShow: role === 'MANAGER',
    hasFeedback: paneFeedback !== null,
  });

  const serviceIds = useMemo(() => booking.lines.map((line) => line.serviceId), [booking.lines]);
  const approvedRangeLabel = useMemo(
    () => buildApprovedRangeLabel(booking.scheduledAt, booking.totalDurationMins, formatTime),
    [booking.scheduledAt, booking.totalDurationMins, formatTime],
  );
  const statusLabels = buildBookingStatusLabels(t);

  useInitialSlotSuggestions({
    enabled: initialActionState === 'slot-conflict',
    tenantSlug,
    scheduledAt: booking.scheduledAt,
    serviceIds,
    errorMessage: t('loadingAlternativesError'),
    setSlotSuggestions,
    setActionState,
    setInlineError,
    setIsLoading: setIsLoadingSlotSuggestions,
  });

  const handleBookingRefreshed = buildBookingRefreshedHandler({ setBooking, setActionState });

  const handleApprove = buildApproveHandler({
    bookingId: booking.bookingId,
    scheduledAt: booking.scheduledAt,
    tenantSlug,
    serviceIds,
    mutateAsync: approveBookingMutation.mutateAsync,
    setBooking,
    setActionState,
    setSheetState,
    setSlotSuggestions,
    setInlineError,
    setConflictCode,
    translateLoadingAlternativesError: () => t('loadingAlternativesError'),
    translateApproveError: () => t('approveError'),
  });

  return (
    <div
      className={cn('space-y-4 lg:space-y-6', hasPane && 'pb-28 lg:pb-0')}
      data-testid="booking-detail-page"
    >
      <BookingTopbarBadge status={booking.status} />
      {showHeaderStatusBadge && (
        <div className="flex justify-end">
          <Badge
            className={cn(
              'shrink-0 rounded-full border-0 px-4 py-2 text-sm font-semibold sm:px-5 sm:py-2.5 sm:text-base',
              BOOKING_STATUS_CLASSES[booking.status] ?? 'bg-gray-100 text-gray-600',
            )}
          >
            {statusLabels[booking.status] ?? booking.status}
          </Badge>
        </div>
      )}

      <div className={cn('grid gap-6', hasPane && 'lg:grid-cols-[minmax(0,1fr)_22rem]')}>
        <div className="space-y-4">
          <BookingDetailMainBanner
            actionState={actionState}
            booking={booking}
            approvedRangeLabel={approvedRangeLabel}
            noShowEndLabel={noShowEndLabel}
            correctionPoints={correctionPoints}
            onRefresh={noShowOutcome.onRefresh}
            canCorrectNoShow={role === 'MANAGER'}
          />

          <BookingDecisionBanner
            needsDecision={bookingNeedsDecision(booking)}
            canDecide={role === 'MANAGER'}
          />

          {actionState === 'slot-conflict' && (
            <SlotConflictAlert
              requestedAt={booking.scheduledAt}
              conflictCode={conflictCode}
              totalDurationMins={booking.totalDurationMins}
              suggestions={slotSuggestions}
              isLoading={isLoadingSlotSuggestions}
              onChooseSlot={(startsAt) => void handleApprove(startsAt)}
              onBack={() => {
                setActionState('idle');
                setSlotSuggestions([]);
                setIsLoadingSlotSuggestions(false);
              }}
            />
          )}

          <BookingDetailMain booking={booking} />

          {hasNoShowHistory(booking.statusHistory) && (
            <BookingStatusHistory entries={booking.statusHistory} />
          )}
        </div>

        <BookingDetailAsideCard
          actionState={actionState}
          booking={booking}
          backHref={backHref}
          feedback={paneFeedback}
          noShowAvailableAt={noShowAvailableAt}
          canCorrectNoShow={role === 'MANAGER'}
          canDecide={role === 'MANAGER'}
          onBookingRefreshed={handleBookingRefreshed}
          onOpenNoShow={() => setSheetState('no-show')}
          onOpenCorrectNoShow={() => setSheetState('correct-no-show')}
          onBackWithoutApprove={() => {
            setActionState('idle');
            setSlotSuggestions([]);
            setInlineError(null);
          }}
          onOpenComplete={() =>
            router.push(
              appendReturnTo(`/dashboard/bookings/${booking.bookingId}/complete`, returnTo),
            )
          }
          onOpenReschedule={() =>
            router.push(
              appendReturnTo(`/dashboard/bookings/${booking.bookingId}/reschedule`, returnTo),
            )
          }
          onOpenCancel={() => setSheetState('cancel')}
          onApprove={() => void handleApprove()}
          onOpenReject={() => setSheetState('reject')}
          onOpenRequestInfo={() => setSheetState('info')}
        />
      </div>

      <BookingDetailSheets
        bookingId={booking.bookingId}
        contactName={booking.contactName}
        correctionPoints={correctionPoints}
        correctionServices={booking.lines.map((line) => line.serviceName).join(', ')}
        sheetState={sheetState}
        isSubmitting={actionState === 'submitting'}
        locale={locale}
        onClose={() => setSheetState(null)}
        onSubmittingStart={() => {
          setActionState('submitting');
          setInlineError(null);
        }}
        onRejected={sheetOutcomes.onRejected}
        onInfoRequested={sheetOutcomes.onInfoRequested}
        onCancelled={sheetOutcomes.onCancelled}
        onSettleError={(message, isValidationError) => {
          setActionState('idle');
          if (!isValidationError) setInlineError(message);
        }}
        onNoShowMarked={noShowOutcome.onNoShowMarked}
        onNoShowFailed={noShowOutcome.onNoShowFailed}
        onNoShowCorrected={noShowOutcome.onNoShowCorrected}
        onCorrectFailed={noShowOutcome.onCorrectFailed}
      />
    </div>
  );
}
