// @vitest-environment jsdom
import { renderWithIntl } from '@/test-utils';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import type { AvailableSlot } from '@ikaro/types';
import { SlotPickerView } from './SlotPickerView';

const SLOTS: AvailableSlot[] = [
  {
    startsAt: '2026-06-15T12:00:00.000Z',
    appointmentEndsAt: '2026-06-15T12:50:00.000Z',
    endsAt: '2026-06-15T13:00:00.000Z',
  },
  {
    startsAt: '2026-06-15T13:00:00.000Z',
    appointmentEndsAt: '2026-06-15T13:50:00.000Z',
    endsAt: '2026-06-15T14:00:00.000Z',
  },
];

function renderView(overrides?: Partial<Parameters<typeof SlotPickerView>[0]>) {
  return renderWithIntl(
    <SlotPickerView
      status="ready"
      slots={SLOTS}
      selectedSlot={null}
      onSelectSlot={vi.fn()}
      onRetry={vi.fn()}
      {...overrides}
    />,
  );
}

describe('SlotPickerView', () => {
  it('shows a loading message', () => {
    renderView({ status: 'loading', slots: [] });
    expect(screen.getByText('Carregando horários...')).toBeInTheDocument();
  });

  it('shows the load error with a retry that calls onRetry', async () => {
    const onRetry = vi.fn();
    renderView({ status: 'error', slots: [], onRetry });
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the empty state as an output with the rounded look and no inline style', () => {
    renderView({ slots: [] });
    const empty = screen.getByTestId('slot-picker-empty');
    expect(empty.tagName).toBe('OUTPUT');
    expect(empty).toHaveClass('rounded-xl');
    expect(empty).not.toHaveAttribute('style');
  });

  it('draws one pressed-state button per slot and reports the chosen one', async () => {
    const onSelectSlot = vi.fn();
    renderView({ selectedSlot: SLOTS[0], onSelectSlot });
    const buttons = screen.getAllByTestId('time-slot');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[0]).toHaveClass('rounded-xl', 'border-blue-600', 'bg-blue-600', 'text-white');
    expect(buttons[1]).toHaveClass('border-blue-200', 'bg-white', 'text-blue-700');
    await userEvent.click(buttons[1]);
    expect(onSelectSlot).toHaveBeenCalledWith(SLOTS[1]);
  });

  it('marks only the slots inside the notice with a dot', () => {
    renderView({ noticeStarts: new Set([SLOTS[1].startsAt]) });
    const dots = screen.getAllByTestId('within-notice-dot');
    expect(dots).toHaveLength(1);
    expect(screen.getAllByTestId('time-slot')[1]).toContainElement(dots[0]);
  });

  it('draws classes only: no style attribute, no tenant branding variable', () => {
    const { container } = renderView({ selectedSlot: SLOTS[0] });
    expect(container.querySelector('[style]')).toBeNull();
    expect(container.innerHTML).not.toContain('--ba-');
  });

  it('passes axe', async () => {
    const { container } = renderView({ selectedSlot: SLOTS[0] });
    expect(await axe(container)).toHaveNoViolations();
  });
});
