// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { Calendar } from './calendar';

describe('Calendar', () => {
  it('renders localized month text', () => {
    renderWithIntl(
      <Calendar mode="single" month={new Date(2026, 6, 1)} selected={new Date(2026, 6, 13)} />,
    );

    expect(screen.getByText(/julho 2026/i)).toBeInTheDocument();
  });

  it('follows the active system locale', () => {
    renderWithIntl(
      <Calendar mode="single" month={new Date(2026, 6, 1)} selected={new Date(2026, 6, 13)} />,
      { locale: 'en' },
    );

    expect(screen.getByText(/july 2026/i)).toBeInTheDocument();
  });

  it('renders selected days with white text', () => {
    const { container } = renderWithIntl(
      <Calendar mode="single" month={new Date(2026, 6, 1)} selected={new Date(2026, 6, 13)} />,
    );

    expect(container.querySelector('[data-day="2026-07-13"][data-selected="true"]')).toHaveClass(
      '!text-primary-foreground',
    );
  });

  it('selects the focused day with Enter', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { container } = renderWithIntl(
      <Calendar
        mode="single"
        month={new Date(2026, 6, 1)}
        selected={undefined}
        onSelect={onSelect}
      />,
    );

    const day = container.querySelector<HTMLButtonElement>('[data-day="2026-07-15"] button');
    day?.focus();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toEqual(new Date(2026, 6, 15));
  });
});
