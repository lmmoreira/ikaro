'use client';

import type { RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { Unlock } from 'lucide-react';
import { cn } from '@/shared/utils/cn';
import { minutesToTime } from '@/features/booking/schedule/date-utils';
import type { TimelineDayData } from '@/features/booking/schedule/schedule-timeline';
import {
  renderTimelineEvent,
  type ScheduleTimelineRenderProps,
} from './ScheduleTimelineEventRenderer';

interface ScheduleTimelineBoardProps extends ScheduleTimelineRenderProps {
  readonly timeline: TimelineDayData;
  readonly compact: boolean;
  readonly slotLabels: readonly string[];
  // TD44 Story 4 — scroll-to-now marker, wired by the caller (ScheduleMainView/
  // ScheduleResourceColumnsBoard/ScheduleWeekView) only for the board(s) whose viewed date/week
  // actually includes "now". Omitted entirely (undefined) means no marker renders, same as today.
  readonly nowMarkerRef?: RefObject<HTMLDivElement | null>;
  readonly nowMarkerTopPx?: number;
  // TD44 Story 3 — true when this board is a non-first member of a shared hour-axis group: its
  // grid/events already render against the caller-supplied shared range (baked into `timeline`
  // itself, not a separate prop), so its own hour-label column would just repeat the first
  // member's. Omitted/false renders the label column exactly as before this story.
  readonly hideLabelColumn?: boolean;
}

function NowMarker({
  nowMarkerRef,
  nowMarkerTopPx,
}: {
  readonly nowMarkerRef?: RefObject<HTMLDivElement | null>;
  readonly nowMarkerTopPx?: number;
}): React.JSX.Element | null {
  if (!nowMarkerRef || nowMarkerTopPx === undefined) return null;
  return (
    <div
      ref={nowMarkerRef}
      data-testid="schedule-now-marker"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0"
      style={{ top: `${nowMarkerTopPx}px` }}
    />
  );
}

function TimelineEmptyState({
  compact,
  t,
  nowMarkerRef,
  nowMarkerTopPx,
}: {
  readonly compact: boolean;
  readonly t: ReturnType<typeof useTranslations>;
  readonly nowMarkerRef?: RefObject<HTMLDivElement | null>;
  readonly nowMarkerTopPx?: number;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'relative flex items-center justify-center rounded-2xl border border-dashed border-gray-300 bg-surface-panel px-4 text-center',
        compact ? 'min-h-[10rem]' : 'min-h-[14rem] p-6',
      )}
    >
      <div className="space-y-2">
        <div
          className={cn(
            'mx-auto flex items-center justify-center rounded-full bg-gray-100 text-muted-foreground',
            compact ? 'h-8 w-8' : 'mb-3 h-11 w-11',
          )}
        >
          <Unlock className={cn(compact ? 'h-4 w-4' : 'h-5 w-5')} />
        </div>
        <p className={cn('font-semibold text-gray-900', compact ? 'text-xs' : 'text-sm')}>
          {t('statusClosed')}
        </p>
        <p className={cn('text-gray-500', compact ? 'text-[0.625rem]' : 'text-sm')}>
          {t('closedDayEmpty')}
        </p>
      </div>
      {/* TD44 Story 4 — a "today" that's closed still needs its marker mounted so scroll-to-now
          fires (there's nothing meaningful to scroll to within this small box, but the AC's own
          wording — "the viewed range includes today" — doesn't carve out a closed exception, and
          Week view's scroll guard is keyed per date, so a missing mount here silently blocks the
          scroll for the whole week if today happens to be the tenant's one closed weekday). */}
      <NowMarker nowMarkerRef={nowMarkerRef} nowMarkerTopPx={nowMarkerTopPx} />
    </div>
  );
}

function TimelineCompactBoard({
  timeline,
  props,
  t,
  hideLabelColumn,
}: {
  readonly timeline: TimelineDayData;
  readonly props: ScheduleTimelineBoardProps;
  readonly t: ReturnType<typeof useTranslations>;
  readonly hideLabelColumn?: boolean;
}): React.JSX.Element {
  const timelineHeight = timeline.slotCount * timeline.slotHeight;
  const compactLabelStep = Math.max(1, Math.round(60 / props.slotGranularityMinutes));
  const compactLabelIndexes = Array.from({ length: timeline.slotCount }, (_, index) => index)
    .filter((index) => index % compactLabelStep === 0)
    .filter((index, position, indexes) => indexes.indexOf(index) === position);

  const grid = (
    <div
      className="relative rounded-2xl border border-gray-200 bg-surface-panel"
      style={{ height: `${timelineHeight}px` }}
    >
      {Array.from({ length: timeline.slotCount }, (_, index) => (
        <div
          key={`compact-line-${timeline.timelineStartMinutes}-${index}`}
          className="absolute inset-x-0 border-t border-gray-200"
          style={{ top: `${index * timeline.slotHeight}px` }}
        />
      ))}

      {timeline.events.map((event) => renderTimelineEvent(event, timeline, true, props, t))}
      <NowMarker nowMarkerRef={props.nowMarkerRef} nowMarkerTopPx={props.nowMarkerTopPx} />
    </div>
  );

  // TD44 Story 3 — a non-first shared-axis member's label column is suppressed only at the `lg`
  // breakpoint and up, where ScheduleWeekView's day-cards actually sit side by side (its own
  // `grid lg:grid-cols-7` wrapper). Below `lg` those cards stack vertically instead — each one is
  // its own full-width row with no adjacent card to read a shared ruler off, so every card must
  // keep its own labels there regardless of hideLabelColumn.
  return (
    <div className="space-y-2">
      <div
        className={cn(
          'grid grid-cols-[3rem_minmax(0,1fr)] gap-0',
          hideLabelColumn && 'lg:grid-cols-[minmax(0,1fr)]',
        )}
      >
        <div
          data-testid="schedule-timeline-label-column"
          className={cn('relative', hideLabelColumn && 'lg:hidden')}
          style={{ height: `${timelineHeight}px` }}
        >
          {compactLabelIndexes.map((index) => (
            <div
              key={`compact-label-${timeline.timelineStartMinutes}-${index}`}
              className="absolute left-0 -translate-y-1/2 pr-2 text-[0.625rem] font-semibold text-gray-400"
              style={{ top: `${index * timeline.slotHeight}px` }}
            >
              {minutesToTime(timeline.timelineStartMinutes + index * props.slotGranularityMinutes)}
            </div>
          ))}
        </div>

        {grid}
      </div>
    </div>
  );
}

function TimelineDesktopBoard({
  timeline,
  slotLabels,
  props,
  t,
  hideLabelColumn,
}: {
  readonly timeline: TimelineDayData;
  readonly slotLabels: readonly string[];
  readonly props: ScheduleTimelineBoardProps;
  readonly t: ReturnType<typeof useTranslations>;
  readonly hideLabelColumn?: boolean;
}): React.JSX.Element {
  const timelineHeight = timeline.slotCount * timeline.slotHeight;

  const grid = (
    <div
      className="relative rounded-2xl border border-gray-200 bg-surface-panel"
      style={{ height: `${timelineHeight}px` }}
    >
      {Array.from({ length: timeline.slotCount }, (_, index) => (
        <div
          key={`line-${timeline.timelineStartMinutes}-${index}`}
          className="absolute inset-x-0 border-t border-gray-200"
          style={{ top: `${index * timeline.slotHeight}px` }}
        />
      ))}

      {timeline.events.map((event) => renderTimelineEvent(event, timeline, false, props, t))}
      <NowMarker nowMarkerRef={props.nowMarkerRef} nowMarkerTopPx={props.nowMarkerTopPx} />
    </div>
  );

  // TD44 Story 3 — a non-first shared-axis member renders only the grid (already positioned
  // against the caller-supplied shared range) with no label column of its own.
  if (hideLabelColumn) {
    return grid;
  }

  return (
    <div className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-0">
      <div
        data-testid="schedule-timeline-label-column"
        className="relative"
        style={{ height: `${timelineHeight}px` }}
      >
        {slotLabels.map((label, index) => (
          <div
            key={`${label}-${index}`}
            className="flex items-start pr-2 pt-1 text-[0.6875rem] font-semibold text-gray-400"
            style={{ height: `${timeline.slotHeight}px` }}
          >
            {label}
          </div>
        ))}
      </div>

      {grid}
    </div>
  );
}

// Extracted from SchedulePage (TD37-S5A) — the timeline board layout (empty state, compact
// week-card board, desktop day board) is a cohesive, self-contained piece of the page, independent
// of the per-event rendering it delegates to (ScheduleTimelineEventRenderer) and of the
// data-fetching/state above it.
export function ScheduleTimelineBoard(props: ScheduleTimelineBoardProps): React.JSX.Element {
  const t = useTranslations('dashboard.schedule');
  const { timeline, compact, slotLabels, hideLabelColumn } = props;
  const hasHours = !timeline.selectedDayClosed;

  if (!hasHours) {
    return (
      <TimelineEmptyState
        compact={compact}
        t={t}
        nowMarkerRef={props.nowMarkerRef}
        nowMarkerTopPx={props.nowMarkerTopPx}
      />
    );
  }

  if (compact) {
    return (
      <TimelineCompactBoard
        timeline={timeline}
        props={props}
        t={t}
        hideLabelColumn={hideLabelColumn}
      />
    );
  }

  return (
    <TimelineDesktopBoard
      timeline={timeline}
      slotLabels={slotLabels}
      props={props}
      t={t}
      hideLabelColumn={hideLabelColumn}
    />
  );
}
