// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StaffBookingDetailResponse } from '@ikaro/types';
import { finishDialogExit, holdDialogExit } from '@/shared/lib/dialog/dialog-exit.fixture';
import { renderWithIntl } from '@/test-utils';
import { makeSchedulingException } from '../../scheduling-exceptions/scheduling-exception.fixtures';
import { BookingDecisionPanel } from './BookingDecisionPanel';

// The real sheets, not stand-ins: what is checked is that the dialog that is leaving is the same one
// that was open (React keeps it) when the panel changes what it draws as the sheet closes.
const decision = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/features/booking/hooks/useBookingDecision', () => ({
  useBookingDecision: () => decision.value,
}));

const booking = { bookingId: 'b-1', status: 'APPROVED', hasOpenException: true };

function setDecision(overrides: Record<string, unknown>): void {
  decision.value = {
    entries: [makeSchedulingException({ id: 'e1' })],
    isLoading: false,
    isError: false,
    retryLoad: vi.fn(),
    sheet: null,
    sheetError: null,
    isSubmitting: false,
    refreshFailed: false,
    openSheet: vi.fn(),
    closeSheet: vi.fn(),
    submitReassign: vi.fn(),
    submitCancel: vi.fn(),
    ...overrides,
  };
}

function panel(): React.JSX.Element {
  return (
    <BookingDecisionPanel
      booking={booking as StaffBookingDetailResponse}
      onBookingRefreshed={vi.fn()}
    />
  );
}

describe('BookingDecisionPanel — the sheet leaving as the panel changes', () => {
  it.each([
    ['no open entry is left', { entries: [] }],
    ['the booking could not be reloaded', { refreshFailed: true }],
  ])('keeps the same dialog, closed, until its exit ends when %s', (_name, change) => {
    const release = holdDialogExit();
    try {
      setDecision({ sheet: { kind: 'cancel', ids: ['e1'], nonce: 1 } });
      const { rerender } = renderWithIntl(panel());
      const open = screen.getByRole('dialog');
      expect(open).toHaveAttribute('data-state', 'open');

      setDecision({ sheet: null, ...change });
      rerender(panel());

      const leaving = screen.getByRole('dialog');
      expect(leaving).toBe(open);
      expect(leaving).toHaveAttribute('data-state', 'closed');
      finishDialogExit(leaving);
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      release();
    }
  });
});
