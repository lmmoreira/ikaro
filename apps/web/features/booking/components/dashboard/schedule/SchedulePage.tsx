'use client';

import type {
  ScheduleClosureListResponse,
  ScheduleOpeningListResponse,
  StaffBookingListResponse,
  TenantBusinessHours,
} from '@ikaro/types';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { WeekNav } from '@/shells/dashboard/components/WeekNav';
import { useOpenGeneration } from '@/shared/lib/dialog/use-open-generation';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { toLocalDate } from '@/features/booking/schedule/schedule-timeline';
import { useSchedulePageController } from '@/features/booking/schedule/useSchedulePageController';
import { useTenant } from '@/providers/tenant-provider';
import { FloatingFilterDock } from '../FloatingFilterDock';
import { ClosureFormSheet } from './ClosureFormSheet';
import { OpeningFormSheet } from './OpeningFormSheet';
import { RemoveClosureDialog } from './RemoveClosureDialog';
import { RemoveOpeningDialog } from './RemoveOpeningDialog';
import { ResourceFilterMenu } from './ResourceFilterMenu';
import { ScheduleDayHeader } from './ScheduleDayHeader';
import { ScheduleMainView } from './ScheduleMainView';
import { ScheduleStatusFilterMenu } from './ScheduleStatusFilterMenu';

interface SchedulePageProps {
  readonly initialClosures: ScheduleClosureListResponse;
  readonly initialOpenings: ScheduleOpeningListResponse;
  readonly initialBookings: StaffBookingListResponse;
  readonly businessHours: TenantBusinessHours;
  readonly todayKey: string;
  readonly weekStartKey: string;
  readonly initialSelectedDateKey?: string;
  readonly slotGranularityMinutes: 15 | 30 | 60;
}

export function SchedulePage(props: SchedulePageProps): React.JSX.Element {
  const {
    ui,
    businessHours,
    todayKey,
    slotGranularityMinutes,
    timezone,
    statusLabels,
    scheduleViewMode,
    setPersistedViewMode,
    weekDayInfo,
    activeDates,
    dimmedDates,
    selectedDayTimeline,
    weekTimelineCards,
    selectedDayLabel,
    bookingCount,
    slotLabels,
    scheduleReturnTo,
    weekNav,
    mutationHandlers,
    statusFilter,
    resourceFilter,
    scheduleFetchError,
    resourceNameById,
    bookingsItems,
    visibleClosures,
    visibleOpenings,
  } = useSchedulePageController(props);
  const { role } = useTenant();
  const t = useTranslations('dashboard.schedule');
  const locale = useResolvedLocale();
  const queryClient = useQueryClient();
  // A form sheet gets fresh state for each opening; the key changes on opening, never on closing, so
  // the sheet is not swapped for a closed copy while it is still leaving.
  const closureGeneration = useOpenGeneration(ui.closureSheetOpen);
  const openingGeneration = useOpenGeneration(ui.openingSheetOpen);

  const isWeekView = scheduleViewMode === 'week';
  // Bounded multi-resource columns (M22-S06) — MANAGER-only, driven entirely by the same
  // ResourceFilterMenu checkboxes; zero checked keeps today's exact single-timeline behavior.
  const showResourceColumns = role === 'MANAGER' && resourceFilter.selectedResourceIdSet.size > 0;

  return (
    <div className="space-y-4 px-4 pb-8">
      {scheduleFetchError ? (
        <FeedbackMessage
          title={t('fetchError')}
          // The page merges several queries (closures, openings, the week's day grids); retrying the
          // failed ones is what a manager means by "try again".
          onRetry={() =>
            void queryClient.refetchQueries({
              queryKey: ['schedule'],
              type: 'active',
              predicate: (query) => query.state.status === 'error',
            })
          }
          retryLabel={t('retry')}
          testId="schedule-fetch-error"
        >
          {resolveErrorMessageFromApiError(scheduleFetchError, locale)}
        </FeedbackMessage>
      ) : null}

      {/* TD44 Story 4 — pinned below the dashboard Topbar (sticky top-0 z-10 itself;
          top-[3.375rem] matches the same already-verified topbar-height offset CustomerTabNav
          uses for its own sticky sub-header), so the week/day picker and filters stay put while
          only the calendar grid below scrolls — reusing the shell's own sticky pattern
          (Sidebar/Topbar) rather than a new nested scroll container. z-30 (matching
          ResourceFilterMenu's own always-on-top FAB) — the grid's own booking/opening blocks
          reach z-20, which would otherwise paint over this as they scroll under it. */}
      <div className="sticky top-[3.375rem] z-30 space-y-4 bg-surface-app pb-2">
        <WeekNav
          windowStart={toLocalDate(ui.weekStartKey)}
          windowDays={7}
          today={toLocalDate(todayKey)}
          onPrev={weekNav.handlePrevWeek}
          onNext={weekNav.handleNextWeek}
          selectedDate={ui.selectedDateKey}
          onSelectDate={weekNav.handleSelectDate}
          activeDates={activeDates}
          dimmedDates={dimmedDates}
        />

        <ScheduleDayHeader
          selectedDayLabel={selectedDayLabel}
          bookingCount={bookingCount}
          scheduleViewMode={scheduleViewMode}
          onViewModeChange={setPersistedViewMode}
          onGoToToday={weekNav.handleGoToToday}
          selectedDayClosed={selectedDayTimeline.selectedDayClosed}
          onOpenSpecialDay={() => {
            ui.setClosureWarning(null);
            ui.setOpeningSheetOpen(true);
            ui.setClosureSheetOpen(false);
          }}
          onBlockPeriod={() => {
            ui.setClosureWarning(null);
            ui.setClosureSheetOpen(true);
            ui.setOpeningSheetOpen(false);
          }}
          closureWarning={ui.closureWarning}
        />
      </div>

      {/* The grid's booking/opening blocks use z-5..z-20, which would otherwise compete with the
          shell Topbar (z-10) and paint over it while scrolling — isolate keeps them in their own
          stacking context, below both the Topbar and the z-30 sticky strip above. */}
      <div className="isolate" data-testid="schedule-grid-stacking-context">
        <ScheduleMainView
          isWeekView={isWeekView}
          showResourceColumns={showResourceColumns}
          weekDayInfo={weekDayInfo}
          weekTimelineCards={weekTimelineCards}
          selectedDateKey={ui.selectedDateKey}
          todayKey={todayKey}
          onSelectDate={weekNav.handleSelectDate}
          slotGranularityMinutes={slotGranularityMinutes}
          statusLabels={statusLabels}
          timezone={timezone}
          scheduleReturnTo={scheduleReturnTo}
          onOpeningClick={ui.setRemoveOpeningTarget}
          onClosureClick={ui.setRemoveClosureTarget}
          selectedResourceIdSet={resourceFilter.selectedResourceIdSet}
          resourceNameById={resourceNameById}
          bookingsItems={bookingsItems}
          selectedStatusSet={statusFilter.selectedStatusSet}
          visibleClosures={visibleClosures}
          visibleOpenings={visibleOpenings}
          businessHours={businessHours}
          selectedDayTimeline={selectedDayTimeline}
          slotLabels={slotLabels}
        />
      </div>

      {/* The dock stacks its children along the corner, the LAST one nearest it: status stays where it is today, the resource filter above it. */}
      <FloatingFilterDock pageKey="schedule">
        {role === 'MANAGER' && (
          <ResourceFilterMenu
            containerRef={ui.resourceFilterRef}
            open={ui.resourceFilterOpen}
            onToggleOpen={resourceFilter.handleToggleResourceFilterOpen}
            selectedResourceIdSet={resourceFilter.selectedResourceIdSet}
            onToggleResource={resourceFilter.handleToggleResource}
            onReset={resourceFilter.handleResetResourceFilter}
            onClose={resourceFilter.handleCloseResourceFilter}
          />
        )}
        <ScheduleStatusFilterMenu
          containerRef={ui.statusFilterRef}
          open={ui.statusFilterOpen}
          onToggleOpen={statusFilter.handleToggleStatusFilterOpen}
          selectedStatusSet={statusFilter.selectedStatusSet}
          statusLabels={statusLabels}
          onToggleStatus={statusFilter.handleToggleStatus}
          onReset={statusFilter.handleResetStatusFilter}
          onClose={statusFilter.handleCloseStatusFilter}
        />
      </FloatingFilterDock>

      <ClosureFormSheet
        key={`closure-${closureGeneration}-${ui.selectedDateKey}`}
        open={ui.closureSheetOpen}
        initialDate={ui.selectedDateKey}
        todayKey={todayKey}
        timezone={businessHours.timezone}
        slotGranularityMinutes={slotGranularityMinutes}
        onClose={() => ui.setClosureSheetOpen(false)}
        onSubmit={mutationHandlers.handleCreateClosure}
      />

      <OpeningFormSheet
        key={`opening-${openingGeneration}-${ui.selectedDateKey}`}
        open={ui.openingSheetOpen}
        initialDate={ui.selectedDateKey}
        todayKey={todayKey}
        timezone={businessHours.timezone}
        slotGranularityMinutes={slotGranularityMinutes}
        onClose={() => ui.setOpeningSheetOpen(false)}
        onSubmit={mutationHandlers.handleCreateOpening}
      />

      <RemoveClosureDialog
        open={ui.removeClosureTarget !== null}
        target={ui.removeClosureTarget}
        onClose={() => ui.setRemoveClosureTarget(null)}
        onSubmit={mutationHandlers.handleRemoveClosure}
        resourceNameById={resourceNameById}
      />

      <RemoveOpeningDialog
        open={ui.removeOpeningTarget !== null}
        target={ui.removeOpeningTarget}
        onClose={() => ui.setRemoveOpeningTarget(null)}
        onSubmit={mutationHandlers.handleRemoveOpening}
        resourceNameById={resourceNameById}
      />
    </div>
  );
}
