// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { finishDialogExit, holdDialogExit } from '@/shared/lib/dialog/dialog-exit.fixture';
import { renderWithIntl } from '@/test-utils';
import { RemoveClosureDialog } from './RemoveClosureDialog';
import { RemoveOpeningDialog } from './RemoveOpeningDialog';

// These two keep the real sheet shell: the exit only happens when the dialog stays rendered with
// `open` false and the item it was showing, which is what the page does as it clears its target.
const closure = {
  id: 'closure-1',
  date: '2026-07-04',
  startTime: '09:00',
  endTime: '12:00',
  reason: 'MAINTENANCE' as const,
  notes: 'Preventive work',
  resourceId: null,
};
const opening = {
  id: 'opening-1',
  date: '2026-07-04',
  startTime: '09:00',
  endTime: '12:00',
  notes: 'Extra hours',
  resourceId: null,
};

describe('the removal dialogs leaving', () => {
  it('RemoveClosureDialog stays rendered, closed and showing the closure, until the exit ends', () => {
    const release = holdDialogExit();
    try {
      const props = {
        onClose: vi.fn(),
        onSubmit: vi.fn(),
        resourceNameById: new Map<string, string>(),
      };
      const { rerender } = renderWithIntl(<RemoveClosureDialog open target={closure} {...props} />);
      expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');

      rerender(<RemoveClosureDialog open={false} target={null} {...props} />);

      const leaving = screen.getByRole('dialog');
      expect(leaving).toHaveAttribute('data-state', 'closed');
      expect(leaving).toHaveTextContent('Preventive work');
      finishDialogExit(leaving);
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      release();
    }
  });

  it('RemoveOpeningDialog stays rendered, closed and showing the opening, until the exit ends', () => {
    const release = holdDialogExit();
    try {
      const props = {
        onClose: vi.fn(),
        onSubmit: vi.fn(),
        resourceNameById: new Map<string, string>(),
      };
      const { rerender } = renderWithIntl(<RemoveOpeningDialog open target={opening} {...props} />);
      expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');

      rerender(<RemoveOpeningDialog open={false} target={null} {...props} />);

      const leaving = screen.getByRole('dialog');
      expect(leaving).toHaveAttribute('data-state', 'closed');
      expect(leaving).toHaveTextContent('Extra hours');
      finishDialogExit(leaving);
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      release();
    }
  });
});
