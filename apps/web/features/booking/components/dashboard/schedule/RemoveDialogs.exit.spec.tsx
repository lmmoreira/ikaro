// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

describe('the removal dialogs, once a removal failed', () => {
  const closure2 = { ...closure, id: 'closure-2', notes: 'Another closure' };
  const opening2 = { ...opening, id: 'opening-2', notes: 'Another opening' };

  it.each([
    [
      'RemoveClosureDialog',
      'Remover bloqueio',
      (props: Props, target: typeof closure | null, open: boolean) => (
        <RemoveClosureDialog open={open} target={target} {...props} />
      ),
      closure,
      closure2,
    ],
    [
      'RemoveOpeningDialog',
      'Remover abertura',
      (props: Props, target: typeof opening | null, open: boolean) => (
        <RemoveOpeningDialog open={open} target={target} {...props} />
      ),
      opening,
      opening2,
    ],
  ] as const)(
    '%s shows no failure from an earlier removal when it opens for another target',
    async (_name, submitName, draw, first, second) => {
      const release = holdDialogExit();
      try {
        const user = userEvent.setup();
        const props = {
          onClose: vi.fn(),
          onSubmit: vi.fn().mockRejectedValue(new Error('boom')),
          resourceNameById: new Map<string, string>(),
        };
        const { rerender } = renderWithIntl(draw(props, first as never, true));
        await user.click(screen.getByRole('button', { name: new RegExp(submitName) }));
        await waitFor(() => expect(screen.getByTestId('action-sheet-error')).toBeInTheDocument());

        rerender(draw(props, null, false));
        finishDialogExit(screen.getByRole('dialog'));
        expect(screen.queryByRole('dialog')).toBeNull();
        rerender(draw(props, second as never, true));

        expect(screen.getByRole('dialog')).toHaveTextContent(String(second.notes));
        expect(screen.queryByTestId('action-sheet-error')).toBeNull();
      } finally {
        release();
      }
    },
  );
});

type Props = {
  readonly onClose: () => void;
  readonly onSubmit: (id: string) => Promise<void>;
  readonly resourceNameById: ReadonlyMap<string, string>;
};
