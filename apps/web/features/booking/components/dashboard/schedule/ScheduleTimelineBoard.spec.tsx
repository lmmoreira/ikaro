// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BOOKING_STATUS, type BookingStatus } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import type { TimelineDayData } from '@/features/booking/schedule/schedule-timeline';
import { ScheduleTimelineBoard } from './ScheduleTimelineBoard';

const STATUS_LABELS: Record<BookingStatus, string> = {
  [BOOKING_STATUS.PENDING]: 'Pendente',
  [BOOKING_STATUS.INFO_REQUESTED]: 'Info solicitada',
  [BOOKING_STATUS.APPROVED]: 'Aprovado',
  [BOOKING_STATUS.REJECTED]: 'Rejeitado',
  [BOOKING_STATUS.CANCELLED]: 'Cancelado',
  [BOOKING_STATUS.COMPLETED]: 'Concluído',
  [BOOKING_STATUS.NO_SHOW]: 'Não compareceu',
};

function baseProps(timeline: TimelineDayData, compact: boolean) {
  return {
    timeline,
    compact,
    slotGranularityMinutes: 30,
    slotLabels: ['09:00', '09:30'],
    statusLabels: STATUS_LABELS,
    timezone: 'America/Sao_Paulo',
    scheduleReturnTo: '/dashboard/schedule',
    onOpeningClick: vi.fn(),
    onClosureClick: vi.fn(),
  };
}

const CLOSED_TIMELINE: TimelineDayData = {
  selectedOpening: null,
  selectedDayHours: null,
  selectedDayClosed: true,
  timelineStartMinutes: 0,
  timelineEndMinutes: 0,
  slotCount: 0,
  slotHeight: 48,
  events: [],
  isOverriddenByOpening: false,
};

const OPEN_TIMELINE: TimelineDayData = {
  selectedOpening: null,
  selectedDayHours: { open: '09:00', close: '10:00' },
  selectedDayClosed: false,
  timelineStartMinutes: 540,
  timelineEndMinutes: 600,
  slotCount: 2,
  slotHeight: 48,
  events: [
    {
      kind: 'booking',
      id: 'booking-1',
      startMinutes: 540,
      endMinutes: 570,
      title: 'João Silva',
      subtitle: 'Lavagem completa',
      warning: false,
      resourceNames: [],
      laneIndex: 0,
      laneCount: 1,
      booking: {
        bookingId: 'booking-1',
        contactName: 'João Silva',
        serviceNames: ['Lavagem completa'],
        status: BOOKING_STATUS.APPROVED,
        scheduledAt: '2026-08-18T12:00:00.000Z',
        totalDurationMins: 30,
      } as never,
    },
  ],
  isOverriddenByOpening: false,
};

describe('ScheduleTimelineBoard', () => {
  it('renders the empty state when the day is closed', () => {
    renderWithIntl(<ScheduleTimelineBoard {...baseProps(CLOSED_TIMELINE, false)} />);
    expect(screen.getByText('Fechado')).toBeInTheDocument();
    expect(screen.getByText('Este dia está sem horário padrão.')).toBeInTheDocument();
  });

  it('draws the closed-day icon in the muted foreground token (4.5:1 on gray-100)', () => {
    const { container } = renderWithIntl(
      <ScheduleTimelineBoard {...baseProps(CLOSED_TIMELINE, false)} />,
    );
    const circle = container.querySelector('svg')?.parentElement;
    expect(circle).toHaveClass('bg-gray-100', 'text-muted-foreground');
    expect(circle).not.toHaveClass('text-gray-500');
  });

  it('renders a compact board with the booking event, no redundant status/count labels (TD44 Story 4)', () => {
    renderWithIntl(<ScheduleTimelineBoard {...baseProps(OPEN_TIMELINE, true)} />);
    expect(screen.getByText('João Silva')).toBeInTheDocument();
    // Status badge + "N agendamento(s) neste dia" count removed — redundant with the grid itself
    // (and, for Week view specifically, with the day-card's own separate header badge).
    expect(screen.queryByText('Aberto na agenda padrão')).not.toBeInTheDocument();
    expect(screen.queryByText(/agendamento/)).not.toBeInTheDocument();
  });

  it('renders a desktop board with slot labels and the booking event', () => {
    renderWithIntl(<ScheduleTimelineBoard {...baseProps(OPEN_TIMELINE, false)} />);
    expect(screen.getByText('09:00')).toBeInTheDocument();
    expect(screen.getByText('09:30')).toBeInTheDocument();
    expect(screen.getByText('João Silva')).toBeInTheDocument();
  });

  it('suppresses the desktop label column when hideLabelColumn is true, still rendering the grid (TD44 Story 3)', () => {
    renderWithIntl(<ScheduleTimelineBoard {...baseProps(OPEN_TIMELINE, false)} hideLabelColumn />);
    expect(screen.queryByTestId('schedule-timeline-label-column')).not.toBeInTheDocument();
    expect(screen.getByText('João Silva')).toBeInTheDocument();
  });

  it('hides the compact label column only at the lg breakpoint (keeps it mounted for the stacked mobile layout, TD44 Story 3)', () => {
    renderWithIntl(<ScheduleTimelineBoard {...baseProps(OPEN_TIMELINE, true)} hideLabelColumn />);
    // Below `lg`, ScheduleWeekView's day-cards stack vertically — this card must still show its
    // own labels there, so the element stays mounted with a responsive `lg:hidden` class rather
    // than being removed from the DOM outright (jsdom doesn't evaluate the media query itself).
    const labelColumn = screen.getByTestId('schedule-timeline-label-column');
    expect(labelColumn).toHaveClass('lg:hidden');
    expect(screen.getByText('João Silva')).toBeInTheDocument();
  });

  it('never applies lg:hidden to the compact label column when hideLabelColumn is omitted (non-regression, TD44 Story 3)', () => {
    renderWithIntl(<ScheduleTimelineBoard {...baseProps(OPEN_TIMELINE, true)} />);
    expect(screen.getByTestId('schedule-timeline-label-column')).not.toHaveClass('lg:hidden');
  });

  it('renders the label column by default when hideLabelColumn is omitted (non-regression, TD44 Story 3)', () => {
    renderWithIntl(<ScheduleTimelineBoard {...baseProps(OPEN_TIMELINE, false)} />);
    expect(screen.getByTestId('schedule-timeline-label-column')).toBeInTheDocument();
  });

  it('renders no scroll-to-now marker when nowMarkerRef/nowMarkerTopPx are omitted (TD44 Story 4)', () => {
    renderWithIntl(<ScheduleTimelineBoard {...baseProps(OPEN_TIMELINE, false)} />);
    expect(screen.queryByTestId('schedule-now-marker')).not.toBeInTheDocument();
  });

  it('renders the scroll-to-now marker at the given offset when provided (TD44 Story 4)', () => {
    renderWithIntl(
      <ScheduleTimelineBoard
        {...baseProps(OPEN_TIMELINE, false)}
        nowMarkerRef={{ current: null }}
        nowMarkerTopPx={24}
      />,
    );
    const marker = screen.getByTestId('schedule-now-marker');
    expect(marker.style.top).toBe('24px');
  });

  it('mounts the scroll-to-now marker in the closed-day empty state too (TD44 Story 4)', () => {
    renderWithIntl(
      <ScheduleTimelineBoard
        {...baseProps(CLOSED_TIMELINE, false)}
        nowMarkerRef={{ current: null }}
        nowMarkerTopPx={0}
      />,
    );
    expect(screen.getByText('Fechado')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-now-marker')).toBeInTheDocument();
  });
});
