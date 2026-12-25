// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { WeekNav } from './WeekNav';

const windowStart = new Date('2026-06-16T00:00:00');
const today = new Date('2026-06-16T00:00:00');

describe('WeekNav — header', () => {
  it('renders the month/year label for windowStart', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={7}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    expect(screen.getByTestId('week-nav-label')).toHaveTextContent('Junho 2026');
  });

  it('renders both months for a 14-day Agenda window crossing a month boundary', () => {
    renderWithIntl(
      <WeekNav
        windowStart={new Date('2026-10-31T00:00:00')}
        windowDays={14}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    expect(screen.getByTestId('week-nav-label')).toHaveTextContent('Outubro – Novembro 2026');
  });

  it('renders both months for a 7-day Horários week crossing a month boundary', () => {
    renderWithIntl(
      <WeekNav
        windowStart={new Date('2026-10-28T00:00:00')}
        windowDays={7}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    expect(screen.getByTestId('week-nav-label')).toHaveTextContent('Outubro – Novembro 2026');
  });

  it('renders both years when the window crosses a year boundary', () => {
    renderWithIntl(
      <WeekNav
        windowStart={new Date('2026-12-28T00:00:00')}
        windowDays={14}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    expect(screen.getByTestId('week-nav-label')).toHaveTextContent('Dezembro 2026 – Janeiro 2027');
  });

  it('calls onPrev when the ‹ button is clicked', async () => {
    const onPrev = vi.fn();
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={7}
        today={today}
        onPrev={onPrev}
        onNext={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Período anterior' }));
    expect(onPrev).toHaveBeenCalledOnce();
  });

  it('calls onNext when the › button is clicked', async () => {
    const onNext = vi.fn();
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={7}
        today={today}
        onPrev={vi.fn()}
        onNext={onNext}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Próximo período' }));
    expect(onNext).toHaveBeenCalledOnce();
  });

  it('disables the ‹ button when disablePrev is true', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={7}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        disablePrev
      />,
    );
    expect(screen.getByRole('button', { name: 'Período anterior' })).toBeDisabled();
  });

  it('disables the › button when disableNext is true', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={7}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        disableNext
      />,
    );
    expect(screen.getByRole('button', { name: 'Próximo período' })).toBeDisabled();
  });
});

describe('WeekNav — day strip', () => {
  it('renders exactly windowDays day pills', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={7}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    expect(screen.getAllByTestId('week-day')).toHaveLength(7);
  });

  it('renders 14 day pills when windowDays is 14', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={14}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    expect(screen.getAllByTestId('week-day')).toHaveLength(14);
  });

  it('marks today pill with data-today=true', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={7}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    const todayPill = screen
      .getAllByTestId('week-day')
      .find((el) => el.dataset.date === '2026-06-16');
    expect(todayPill).toHaveAttribute('data-today', 'true');
  });

  it('does not mark non-today pills with data-today', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={7}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    const nonTodayPill = screen
      .getAllByTestId('week-day')
      .find((el) => el.dataset.date === '2026-06-17');
    expect(nonTodayPill).not.toHaveAttribute('data-today');
  });

  it('shows day numbers for each date in the window', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={3}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    const pills = screen.getAllByTestId('week-day');
    expect(pills[0]).toHaveTextContent('16');
    expect(pills[1]).toHaveTextContent('17');
    expect(pills[2]).toHaveTextContent('18');
  });

  it('assigns data-date attributes to day pills', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={3}
        today={today}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    const pills = screen.getAllByTestId('week-day');
    expect(pills[0]).toHaveAttribute('data-date', '2026-06-16');
    expect(pills[1]).toHaveAttribute('data-date', '2026-06-17');
    expect(pills[2]).toHaveAttribute('data-date', '2026-06-18');
  });
});

describe('WeekNav — closed days', () => {
  function pill(date: string): HTMLElement {
    const found = screen.getAllByTestId('week-day').find((el) => el.dataset.date === date);
    if (!found) throw new Error(`no pill for ${date}`);
    return found;
  }

  it('keeps a closed day distinct in every state, without fading it', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={4}
        today={today}
        selectedDate="2026-06-17"
        dimmedDates={new Set(['2026-06-16', '2026-06-17', '2026-06-18'])}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    expect(pill('2026-06-16')).toHaveClass('bg-blue-800');
    expect(pill('2026-06-16')).toHaveAttribute('data-closed', 'true');
    expect(pill('2026-06-17')).toHaveClass('bg-gray-600');
    expect(pill('2026-06-17')).toHaveAttribute('data-closed', 'true');
    expect(pill('2026-06-18')).toHaveClass('text-gray-600');
    expect(pill('2026-06-19')).not.toHaveAttribute('data-closed');
    for (const date of ['2026-06-16', '2026-06-17', '2026-06-18']) {
      expect(within(pill(date)).getByText('Fechado')).toHaveClass('sr-only');
      expect(within(pill(date)).getByText(/^\d+$/)).toHaveClass('line-through');
    }
    expect(within(pill('2026-06-19')).queryByText('Fechado')).toBeNull();
    for (const el of screen.getAllByTestId('week-day')) {
      expect(el.className).not.toMatch(/opacity-/);
    }
  });

  it('draws an open selected or current day as before', () => {
    renderWithIntl(
      <WeekNav
        windowStart={windowStart}
        windowDays={3}
        today={today}
        selectedDate="2026-06-17"
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    expect(pill('2026-06-16')).toHaveClass('bg-blue-600');
    expect(pill('2026-06-17')).toHaveClass('bg-gray-950');
  });
});
