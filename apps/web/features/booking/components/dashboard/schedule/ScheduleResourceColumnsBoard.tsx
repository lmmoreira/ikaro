'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type {
  BookingStatus,
  ScheduleClosure,
  ScheduleOpening,
  StaffBookingCardResponse,
  TenantBusinessHours,
} from '@ikaro/types';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useScheduleDayGrid } from '@/features/booking/schedule/useSchedule';
import { buildSlotLabels } from '@/features/booking/schedule/schedule-page-derived';
import { buildBookingDetailHref } from '@/features/booking/schedule/schedule-timeline';
import {
  buildResourceColumns,
  type SpilloverOccupancyIndicator,
} from '@/features/booking/schedule/schedule-resource-columns';
import { getLocalTimeKey, timeToMinutes } from '@/features/booking/schedule/date-utils';
import {
  resolveNowMarkerTopPx,
  useScrollToNowOnce,
} from '@/features/booking/schedule/schedule-scroll-to-now';
import type { ScheduleTimelineRenderProps } from './ScheduleTimelineEventRenderer';
import { ScheduleTimelineBoard } from './ScheduleTimelineBoard';

interface ScheduleResourceColumnsBoardProps extends ScheduleTimelineRenderProps {
  readonly selectedResourceIdSet: ReadonlySet<string>;
  readonly resourceNameById: ReadonlyMap<string, string>;
  // The full, status-unfiltered week bookings list — NOT visibleBookings. See
  // schedule-resource-columns.ts's resolveResourceBookings for why the status filter must be
  // re-applied per matched booking here rather than upstream.
  readonly bookings: readonly StaffBookingCardResponse[];
  readonly selectedStatusSet: ReadonlySet<BookingStatus>;
  readonly closures: readonly ScheduleClosure[];
  readonly openings: readonly ScheduleOpening[];
  readonly selectedDateKey: string;
  readonly todayKey: string;
  readonly businessHours: TenantBusinessHours;
}

// A day whose data hasn't arrived yet must not look identical to a day genuinely empty of
// bookings — the columns board renders its own loading state before the empty-but-valid grid
// ScheduleTimelineBoard already draws for zero events.
function ColumnsFeedback({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex min-h-[14rem] items-center justify-center rounded-2xl border border-dashed border-gray-300 bg-surface-panel px-6 text-center text-sm text-gray-500">
      {children}
    </div>
  );
}

// TD43 — a fixed, non-positioned banner for a booking whose buffer/turnover pushed its real
// occupancy into this day while the booking itself belongs to the previous day's column (see
// SpilloverOccupancyIndicator's own note in schedule-resource-columns.ts for why this isn't a
// timeline block). Links to the same real booking a normal block would.
function ScheduleColumnSpilloverBanner({
  indicator,
  scheduleReturnTo,
  t,
}: {
  readonly indicator: SpilloverOccupancyIndicator;
  readonly scheduleReturnTo: string;
  readonly t: ReturnType<typeof useTranslations>;
}): React.JSX.Element {
  return (
    <Link
      href={buildBookingDetailHref(indicator.bookingId, scheduleReturnTo)}
      data-testid="schedule-column-spillover-banner"
      className="mb-2 block truncate rounded-md border border-orange-200 bg-orange-50 px-2 py-1 text-xs text-orange-900 hover:bg-orange-100"
    >
      {t('dayGridSpilloverOccupancy', {
        time: indicator.endsAtLocalTime,
        name: indicator.contactName,
      })}
    </Link>
  );
}

// Renders one unmodified ScheduleTimelineBoard per checked resource, side by side — the manager's
// bounded curation (ResourceFilterMenu) drives which columns exist, not "every active resource".
// See plan/M22-MULTIVERTICAL-SERVICE-AVAILABILITY.md's M22-S06 entry for the full design.
export function ScheduleResourceColumnsBoard(
  props: ScheduleResourceColumnsBoardProps,
): React.JSX.Element {
  const t = useTranslations('dashboard.schedule');
  const commonT = useTranslations('common');
  const locale = useResolvedLocale();
  const {
    selectedResourceIdSet,
    resourceNameById,
    bookings,
    selectedStatusSet,
    closures,
    openings,
    selectedDateKey,
    todayKey,
    businessHours,
    ...timelineProps
  } = props;

  // TD44 Story 4 — scroll-to-now, anchored to only the first rendered column. Each column can have
  // its own independently-resolved active window (a per-resource exceptional opening), so aligning
  // every column's "now" position at once isn't possible until TD44 Story 3 (shared hour axis)
  // ships — anchoring to one column still gets the page scrolled to a reasonable position today.
  const isToday = selectedDateKey === todayKey;
  const nowMarkerRef = useScrollToNowOnce(isToday, selectedDateKey);
  // Reads props.timezone directly (not timelineProps.timezone) — touching the ...rest object
  // outside the columns useMemo below broke the React Compiler's ability to verify that memo's own
  // dependency array stays stable.
  const nowMinutes = timeToMinutes(getLocalTimeKey(new Date(), props.timezone));

  const resourceIds = useMemo(() => [...selectedResourceIdSet], [selectedResourceIdSet]);
  const dayGrid = useScheduleDayGrid(selectedDateKey, resourceIds);

  const columns = useMemo(
    () =>
      dayGrid.data
        ? buildResourceColumns({
            selectedResourceIds: selectedResourceIdSet,
            resourceNameById,
            dayGridColumns: dayGrid.data.columns,
            bookings,
            selectedStatusSet,
            closures,
            openings,
            selectedDateKey,
            timezone: timelineProps.timezone,
            slotGranularityMinutes: timelineProps.slotGranularityMinutes,
            businessHours,
            placeholderBookingLabel: t('dayGridPlaceholderBooking'),
          })
        : [],
    [
      dayGrid.data,
      selectedResourceIdSet,
      resourceNameById,
      bookings,
      selectedStatusSet,
      closures,
      openings,
      selectedDateKey,
      timelineProps.timezone,
      timelineProps.slotGranularityMinutes,
      businessHours,
      t,
    ],
  );

  if (dayGrid.isError) {
    // Same page-level FeedbackMessage as SchedulePage's own scheduleFetchError, per M22-S06's AC.
    return (
      <FeedbackMessage
        title={t('dayGridFetchError')}
        onRetry={() => void dayGrid.refetch()}
        retryLabel={t('retry')}
        testId="day-grid-fetch-error"
      >
        {resolveErrorMessageFromApiError(dayGrid.error, locale)}
      </FeedbackMessage>
    );
  }

  if (dayGrid.isLoading) {
    return <ColumnsFeedback>{commonT('loading')}</ColumnsFeedback>;
  }

  return (
    <div className="flex gap-4 overflow-x-auto pb-2" data-testid="schedule-resource-columns-board">
      {columns.map((column, index) => {
        const isFirstColumn = index === 0;
        return (
          <div
            key={column.resourceId}
            className="min-w-[16rem] flex-1"
            data-testid="schedule-resource-column"
          >
            <p
              data-testid="schedule-resource-column-name"
              className="mb-2 truncate text-sm font-semibold text-gray-900"
            >
              {column.resourceName}
            </p>
            {column.spilloverOccupancy.map((indicator) => (
              <ScheduleColumnSpilloverBanner
                key={indicator.bookingId}
                indicator={indicator}
                scheduleReturnTo={timelineProps.scheduleReturnTo}
                t={t}
              />
            ))}
            {/* TD44 Story 4 — the per-column "Nothing scheduled this day" message was removed:
                the grid itself already shows this (an empty board with no blocks); the selected
                day's total booking count is shown once, at the page level, in ScheduleDayHeader
                instead of repeating it per column. */}
            <ScheduleTimelineBoard
              timeline={column.timeline}
              compact={false}
              slotLabels={buildSlotLabels(
                column.timeline.slotCount,
                column.timeline.timelineStartMinutes,
                timelineProps.slotGranularityMinutes,
              )}
              hideLabelColumn={!column.rendersOwnLabelColumn}
              {...timelineProps}
              nowMarkerRef={isFirstColumn && isToday ? nowMarkerRef : undefined}
              nowMarkerTopPx={
                isFirstColumn && isToday
                  ? resolveNowMarkerTopPx(
                      column.timeline,
                      timelineProps.slotGranularityMinutes,
                      nowMinutes,
                    )
                  : undefined
              }
            />
          </div>
        );
      })}
    </div>
  );
}
