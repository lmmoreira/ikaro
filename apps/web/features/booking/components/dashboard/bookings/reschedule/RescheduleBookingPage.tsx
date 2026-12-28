'use client';

import { useMemo, useState, type SubmitEvent } from 'react';
import { useTranslations } from 'next-intl';
import {
  BOOKING_STATUS,
  type AvailableSlot,
  type SlotConflictSuggestion,
  type StaffBookingDetailResponse,
} from '@ikaro/types';
import { Card, CardContent } from '@/shared/components/ui/card';
import { AvailabilityCarousel } from '@/features/booking/components/public/AvailabilityCarousel';
import { SlotPicker } from '@/features/booking/components/public/SlotPicker';
import { ApiError } from '@/shared/lib/api/errors';
import { fetchBookingAvailability } from '@/features/booking/api/availability';
import { formatDuration } from '@/shared/lib/formatting/format-duration';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { utcDateFromISO } from '@/shared/lib/formatting/calendar-day';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import {
  extractProblemCode,
  resolveErrorMessageFromApiError,
} from '@/shared/lib/i18n/resolve-error-message';
import { useRescheduleBooking } from '@/features/booking/hooks/useBookingMutations';
import { BookingTopbarBadge } from '../BookingTopbarBadge';
import { useDashboardLeaveGuard } from '@/shells/dashboard/components/use-dashboard-leave-guard';
import { UnsavedChangesDialog } from '@/shared/components/UnsavedChangesDialog';
import { SlotConflictAlert } from './SlotConflictAlert';
import { BookingClientCard } from '../detail/BookingClientCard';
import { RescheduleActionRail } from './RescheduleActionRail';
import { RescheduleNotesCard } from './RescheduleNotesCard';
import { RescheduleSuccessView } from './RescheduleSuccessView';

interface RescheduleBookingPageProps {
  readonly booking: StaffBookingDetailResponse;
  readonly tenantSlug: string;
  readonly maxBookingAdvanceDays: number;
  readonly timezone: string;
  readonly backHref: string;
  readonly agendaHref: string;
  // Both default to the staff booking reschedule (PATCH /bookings/:id/reschedule + the success
  // view). The "Reservas a resolver" route injects its own confirm (resolve → RESCHEDULE, which
  // also closes the entry) and what happens after, and signals a taken slot by throwing an
  // ApiError 409 exactly as the default path does.
  readonly confirmReschedule?: (input: {
    readonly startsAt: string;
    readonly adminNotes?: string;
  }) => Promise<void>;
  readonly onRescheduled?: () => void;
  // The booking's status badge in the topbar belongs to the booking's own routes; the "Reservas a
  // resolver" route is not one, and its topbar never showed it.
  readonly showTopbarBadge?: boolean;
}

export function RescheduleBookingPage({
  booking,
  tenantSlug,
  maxBookingAdvanceDays,
  timezone,
  backHref,
  agendaHref,
  confirmReschedule,
  onRescheduled,
  showTopbarBadge = true,
}: RescheduleBookingPageProps): React.JSX.Element {
  const t = useTranslations('dashboard.bookingDetail');
  const locale = useResolvedLocale();
  const { formatDateLong, formatCalendarDateLong, formatTime } = useFormatting();
  const rescheduleBookingMutation = useRescheduleBooking();
  const initialDate = booking.scheduledAt.slice(0, 10);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [slotSuggestions, setSlotSuggestions] = useState<readonly SlotConflictSuggestion[]>([]);
  const [conflictStartsAt, setConflictStartsAt] = useState<string | null>(null);
  const [conflictCode, setConflictCode] = useState<string | undefined>(undefined);
  const [rescheduled, setRescheduled] = useState(false);
  const [lastReschedule, setLastReschedule] = useState<{
    readonly from: string;
    readonly to: string;
  } | null>(null);
  const [isSubmittingLocal, setIsSubmittingLocal] = useState(false);

  const serviceIds = useMemo(() => booking.lines.map((line) => line.serviceId), [booking.lines]);
  const currentStart = new Date(booking.scheduledAt);
  const currentEnd = new Date(currentStart.getTime() + booking.totalDurationMins * 60_000);
  const pendingSubmit = rescheduleBookingMutation.isPending || isSubmittingLocal;
  // A finished reschedule shows its result in place, so nothing is left to lose.
  const isDirty =
    !rescheduled && (selectedSlot !== null || adminNotes !== '' || selectedDate !== initialDate);
  const leaveGuard = useDashboardLeaveGuard(isDirty, backHref);

  async function performReschedule(startsAt: string): Promise<void> {
    setIsSubmittingLocal(true);
    setError(null);

    try {
      const notes = adminNotes.trim() || undefined;
      if (confirmReschedule) {
        await confirmReschedule({ startsAt, adminNotes: notes });
      } else {
        await rescheduleBookingMutation.mutateAsync({
          id: booking.bookingId,
          body: { scheduledAt: startsAt, ...(notes ? { adminNotes: notes } : {}) },
        });
      }
      if (onRescheduled) {
        onRescheduled();
        return;
      }
      setLastReschedule({ from: booking.scheduledAt, to: startsAt });
      setRescheduled(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        try {
          const availability = await fetchBookingAvailability(tenantSlug, selectedDate, serviceIds);
          setSlotSuggestions(availability.slots);
          setConflictCode(extractProblemCode(err));
          setConflictStartsAt(startsAt);
          return;
        } catch {
          setError(t('loadingAlternativesError'));
          return;
        }
      }

      setError(resolveErrorMessageFromApiError(err, locale));
    } finally {
      setIsSubmittingLocal(false);
    }
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!selectedSlot) {
      setError(t('rescheduleRequired'));
      return;
    }

    await performReschedule(selectedSlot.startsAt);
  }

  // A rescheduled booking is approved, so the badge follows it to its new status.
  const topbarBadge = showTopbarBadge ? (
    <BookingTopbarBadge status={rescheduled ? BOOKING_STATUS.APPROVED : booking.status} />
  ) : null;

  if (rescheduled && lastReschedule) {
    return (
      <>
        {topbarBadge}
        <RescheduleSuccessView
          booking={booking}
          lastReschedule={lastReschedule}
          backHref={backHref}
          agendaHref={agendaHref}
        />
      </>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pb-28 lg:space-y-6 lg:pb-0">
      {topbarBadge}
      {conflictStartsAt && (
        <SlotConflictAlert
          requestedAt={conflictStartsAt}
          conflictCode={conflictCode}
          totalDurationMins={booking.totalDurationMins}
          suggestions={slotSuggestions}
          chooseSlotLabel={t('rescheduleHere')}
          backLabel={t('backWithoutReschedule')}
          onChooseSlot={(startsAt) => void performReschedule(startsAt)}
          onBack={() => {
            setConflictStartsAt(null);
            setSlotSuggestions([]);
          }}
        />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <BookingClientCard booking={booking} />

          <section>
            <Card>
              <CardContent className="p-4">
                <p className="mb-3 text-sm font-semibold text-gray-900">{t('currentSlotLabel')}</p>
                <p className="text-sm font-semibold text-gray-900">
                  {formatDateLong(currentStart)}
                </p>
                <p className="mt-1 text-sm text-gray-600">
                  {formatTime(currentStart)} – {formatTime(currentEnd)} (
                  {formatDuration(booking.totalDurationMins)})
                </p>
              </CardContent>
            </Card>
          </section>

          <section>
            <Card>
              <CardContent className="p-4">
                <p className="mb-3 text-sm font-semibold text-gray-900">
                  {t('chooseNewDateLabel')}
                </p>
                <AvailabilityCarousel
                  slug={tenantSlug}
                  serviceIds={serviceIds}
                  selectedDate={selectedDate}
                  onSelectDate={(date) => {
                    setSelectedDate(date);
                    setSelectedSlot(null);
                  }}
                  carouselDays={14}
                  maxBookingAdvanceDays={maxBookingAdvanceDays}
                  timezone={timezone}
                  variant="dashboard"
                />
              </CardContent>
            </Card>
          </section>

          {selectedDate && (
            <section>
              <Card>
                <CardContent className="p-4">
                  <p className="mb-3 text-sm font-semibold text-gray-900">
                    {t('availableSlotsLabel', {
                      date: formatCalendarDateLong(utcDateFromISO(selectedDate)),
                    })}
                  </p>
                  <SlotPicker
                    slug={tenantSlug}
                    serviceIds={serviceIds}
                    date={selectedDate}
                    selectedSlot={selectedSlot}
                    onSelectSlot={setSelectedSlot}
                    variant="dashboard"
                  />
                </CardContent>
              </Card>
            </section>
          )}

          <RescheduleNotesCard value={adminNotes} onChange={setAdminNotes} />
        </div>

        <RescheduleActionRail
          error={error}
          pendingSubmit={pendingSubmit}
          backHref={backHref}
          onCancelClick={leaveGuard.handleCancelClick}
          currentStart={currentStart}
          currentEnd={currentEnd}
          selectedSlot={selectedSlot}
        />
      </div>
      <UnsavedChangesDialog
        guard={leaveGuard}
        description={t('rescheduleDiscardConfirmDescription')}
      />
    </form>
  );
}
