// @vitest-environment jsdom
import { renderWithIntl } from '@/test-utils';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import type { DaySummary } from '@ikaro/types';
import { AvailabilityCarouselHotsiteView } from './AvailabilityCarouselHotsiteView';

const DAYS: DaySummary[] = [
  { date: '2026-06-29', available: true, slotCount: 4 },
  { date: '2026-06-30', available: false, slotCount: 0 },
  { date: '2026-07-01', available: true, slotCount: 2 },
];

function renderView(overrides?: Partial<Parameters<typeof AvailabilityCarouselHotsiteView>[0]>) {
  return renderWithIntl(
    <AvailabilityCarouselHotsiteView
      status="ready"
      days={DAYS}
      selectedDate={null}
      onSelectDate={vi.fn()}
      onRetry={vi.fn()}
      {...overrides}
    />,
  );
}

describe('AvailabilityCarouselHotsiteView', () => {
  it('shows a loading message', () => {
    renderView({ status: 'loading', days: [] });
    expect(screen.getByText('Carregando disponibilidade...')).toBeInTheDocument();
  });

  it('shows the branded load error with a retry that calls onRetry', async () => {
    const onRetry = vi.fn();
    renderView({ status: 'error', days: [], onRetry });
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('draws every day, selects an available one and disables an unavailable one', async () => {
    const onSelectDate = vi.fn();
    renderView({ selectedDate: '2026-06-29', onSelectDate });
    const options = screen.getAllByTestId('day-option');
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveAttribute('aria-pressed', 'true');
    expect(options[1]).toBeDisabled();
    await userEvent.click(options[2]);
    expect(onSelectDate).toHaveBeenCalledWith('2026-07-01');
  });

  it('keeps the exact tenant-token look of the selected and the unselected day', () => {
    renderView({ selectedDate: '2026-06-29' });
    const [selected, , other] = screen.getAllByTestId('day-option');
    expect(selected.getAttribute('style')).toBe(
      'border-radius: var(--ba-radius); background-color: var(--ba-primary, #2563eb); border-color: var(--ba-primary, #2563eb); color: var(--ba-btn-text, #ffffff); box-shadow: 0 1px 2px rgba(37, 99, 235, 0.18);',
    );
    expect(other.getAttribute('style')).toBe(
      'border-radius: var(--ba-radius); background-color: var(--ba-secondary, rgb(239 246 255)); border-color: var(--ba-secondary, rgb(191 219 254)); color: var(--ba-primary, #1d4ed8); box-shadow: none;',
    );
  });

  it('marks the start of the strip and every month boundary with tenant tokens', () => {
    renderView();
    const markers = screen.getAllByTestId('month-marker');
    expect(markers).toHaveLength(2);
    expect(markers[0]).toHaveClass('text-[var(--ba-text)]');
    expect(markers[0]).not.toHaveClass('border-l');
    expect(markers[1]).toHaveClass('border-l', 'border-[var(--ba-secondary)]');
  });

  it('wraps the days and shows no scroll button when no day is available', () => {
    const { container } = renderView({ days: DAYS.map((day) => ({ ...day, available: false })) });
    expect(screen.getByTestId('fully-booked-message')).toBeInTheDocument();
    // Nothing to scroll to, and nothing a keyboard could focus in a scroll region (axe
    // `scrollable-region-focusable`).
    expect(screen.queryByRole('button', { name: /dias anteriores|previous days/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /próximos dias|next days/i })).toBeNull();
    expect(container.querySelector('.overflow-x-auto')).toBeNull();
    expect(container.querySelector('.flex-wrap')).not.toBeNull();
  });

  it('keeps the scroll buttons and the scroll strip while a day is available', () => {
    const { container } = renderView();
    expect(
      screen.getByRole('button', { name: /dias anteriores|previous days/i }),
    ).toBeInTheDocument();
    expect(container.querySelector('.overflow-x-auto')).not.toBeNull();
  });

  it('never reads a dashboard token (negative control: the class scan would catch one)', () => {
    const { container } = renderView({ selectedDate: '2026-06-29' });
    expect(container.innerHTML).not.toMatch(
      /(?:bg|text|border|ring)-(?:primary|muted|card|foreground)\b/,
    );
    expect(container.innerHTML).toContain('--ba-');
    expect('<i class="bg-primary"></i>').toMatch(
      /(?:bg|text|border|ring)-(?:primary|muted|card|foreground)\b/,
    );
  });

  it('passes axe', async () => {
    const { container } = renderView({ selectedDate: '2026-06-29' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
