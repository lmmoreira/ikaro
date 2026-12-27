// @vitest-environment jsdom
import { renderWithIntl } from '@/test-utils';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import type { AvailableSlot } from '@ikaro/types';
import { SlotPickerHotsiteView } from './SlotPickerHotsiteView';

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

function renderView(overrides?: Partial<Parameters<typeof SlotPickerHotsiteView>[0]>) {
  return renderWithIntl(
    <SlotPickerHotsiteView
      status="ready"
      slots={SLOTS}
      selectedSlot={null}
      onSelectSlot={vi.fn()}
      onRetry={vi.fn()}
      {...overrides}
    />,
  );
}

describe('SlotPickerHotsiteView', () => {
  it('shows a loading message', () => {
    renderView({ status: 'loading', slots: [] });
    expect(screen.getByText('Carregando horários...')).toBeInTheDocument();
  });

  it('shows the branded load error with a retry that calls onRetry', async () => {
    const onRetry = vi.fn();
    renderView({ status: 'error', slots: [], onRetry });
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the empty state as an output on the tenant radius', () => {
    renderView({ slots: [] });
    const empty = screen.getByTestId('slot-picker-empty');
    expect(empty.tagName).toBe('OUTPUT');
    expect(empty.getAttribute('style')).toBe('border-radius: var(--ba-radius);');
  });

  it('draws one pressed-state button per slot and reports the chosen one', async () => {
    const onSelectSlot = vi.fn();
    renderView({ selectedSlot: SLOTS[0], onSelectSlot });
    const buttons = screen.getAllByTestId('time-slot');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(buttons[1]);
    expect(onSelectSlot).toHaveBeenCalledWith(SLOTS[1]);
  });

  it('keeps the exact tenant-token look of the slot buttons', () => {
    renderView({ selectedSlot: SLOTS[0] });
    const [selected, other] = screen.getAllByTestId('time-slot');
    expect(selected.getAttribute('style')).toBe('border-radius: var(--ba-radius);');
    expect(selected).toHaveClass(
      'border-[oklch(54.6%_0.245_262.881)]',
      'bg-[oklch(54.6%_0.245_262.881)]',
      'text-[oklch(100%_0_0)]',
    );
    expect(other).toHaveClass(
      'border-[var(--ba-secondary,rgb(191,219,254))]',
      'bg-[var(--ba-secondary,rgb(239,246,255))]',
      'text-[var(--ba-primary,#1d4ed8)]',
    );
  });

  it('marks a slot inside the minimum notice with a dot, and no other', () => {
    renderView({ noticeStarts: new Set([SLOTS[0].startsAt]) });
    const [first, second] = screen.getAllByTestId('time-slot');
    expect(first.querySelector('[data-testid="within-notice-dot"]')).not.toBeNull();
    expect(second.querySelector('[data-testid="within-notice-dot"]')).toBeNull();
  });

  it('never reads a dashboard token (negative control: the class scan would catch one)', () => {
    const { container } = renderView({ selectedSlot: SLOTS[0] });
    const dashboardToken = /(?:bg|text|border|ring)-(?:primary|muted|card|foreground)\b/;
    expect(container.innerHTML).not.toMatch(dashboardToken);
    expect(container.innerHTML).toContain('--ba-');
    expect('<i class="bg-primary"></i>').toMatch(dashboardToken);
  });

  it('passes axe', async () => {
    const { container } = renderView({ selectedSlot: SLOTS[0] });
    expect(await axe(container)).toHaveNoViolations();
  });
});
