// @vitest-environment jsdom
import { renderWithIntl } from '@/test-utils';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import type { DaySummary } from '@ikaro/types';
import { AvailabilityCarouselView, isMonthStart } from './AvailabilityCarouselView';

const DAYS: DaySummary[] = [
  { date: '2026-06-29', available: true, slotCount: 4 },
  { date: '2026-06-30', available: false, slotCount: 0 },
  { date: '2026-07-01', available: true, slotCount: 2 },
];

function renderView(overrides?: Partial<Parameters<typeof AvailabilityCarouselView>[0]>) {
  return renderWithIntl(
    <AvailabilityCarouselView
      status="ready"
      days={DAYS}
      selectedDate={null}
      onSelectDate={vi.fn()}
      onRetry={vi.fn()}
      {...overrides}
    />,
  );
}

describe('AvailabilityCarouselView', () => {
  it('shows a loading message', () => {
    renderView({ status: 'loading', days: [] });
    expect(screen.getByText('Carregando disponibilidade...')).toBeInTheDocument();
  });

  it('shows the load error with a retry that calls onRetry', async () => {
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

  it('marks the start of the strip and every month boundary', () => {
    renderView();
    const markers = screen.getAllByTestId('month-marker');
    expect(markers).toHaveLength(2);
    expect(markers[0]).not.toHaveClass('border-l');
    expect(markers[1]).toHaveClass('border-l', 'border-gray-200');
    expect(isMonthStart(DAYS, 0)).toBe(true);
    expect(isMonthStart(DAYS, 1)).toBe(false);
    expect(isMonthStart(DAYS, 2)).toBe(true);
  });

  it('shows the fully booked message when no day is available', () => {
    renderView({ days: DAYS.map((day) => ({ ...day, available: false })) });
    expect(screen.getByTestId('fully-booked-message')).toBeInTheDocument();
  });

  it('wraps the days and drops the scroll buttons when no day is available', () => {
    const { container } = renderView({ days: DAYS.map((day) => ({ ...day, available: false })) });
    expect(screen.queryByRole('button', { name: /dias anteriores|previous days/i })).toBeNull();
    expect(container.querySelector('.overflow-x-auto')).toBeNull();
    expect(container.querySelector('.flex-wrap')).not.toBeNull();
  });

  it('draws classes only: no style attribute, no tenant branding variable', () => {
    const { container } = renderView({ selectedDate: '2026-06-29' });
    expect(container.querySelector('[style]')).toBeNull();
    expect(container.innerHTML).not.toContain('--ba-');
    const [selected, , other] = screen.getAllByTestId('day-option');
    expect(selected).toHaveClass('rounded-xl', 'border-blue-600', 'bg-blue-600', 'text-white');
    expect(other).toHaveClass('border-blue-200', 'bg-white', 'text-blue-700');
  });

  it('passes axe', async () => {
    const { container } = renderView({ selectedDate: '2026-06-29' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
