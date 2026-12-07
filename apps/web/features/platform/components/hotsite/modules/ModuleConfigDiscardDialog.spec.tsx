// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { ModuleConfigDiscardDialog } from './ModuleConfigDiscardDialog';

function renderDialog(
  overrides: Partial<Parameters<typeof ModuleConfigDiscardDialog>[0]['discard']> = {},
) {
  const discard = {
    discardConfirmOpen: false,
    confirmDiscard: vi.fn(),
    keepEditing: vi.fn(),
    ...overrides,
  };
  renderWithIntl(<ModuleConfigDiscardDialog discard={discard} />);
  return discard;
}

describe('ModuleConfigDiscardDialog', () => {
  it('renders nothing while the discard is not being asked', () => {
    renderDialog({ discardConfirmOpen: false });

    expect(screen.queryByTestId('module-config-discard-confirm')).not.toBeInTheDocument();
  });

  it('renders the confirmation while it is being asked', () => {
    renderDialog({ discardConfirmOpen: true });

    expect(screen.getByTestId('module-config-discard-confirm')).toBeInTheDocument();
  });

  it('confirms the discard when the discard button is clicked', async () => {
    const user = userEvent.setup();
    const discard = renderDialog({ discardConfirmOpen: true });

    await user.click(screen.getByTestId('module-config-discard-confirm'));

    expect(discard.confirmDiscard).toHaveBeenCalledTimes(1);
  });

  it('keeps editing when "keep editing" is clicked', async () => {
    const user = userEvent.setup();
    const discard = renderDialog({ discardConfirmOpen: true });

    await user.click(screen.getByRole('button', { name: 'Continuar editando' }));

    expect(discard.keepEditing).toHaveBeenCalledTimes(1);
    expect(discard.confirmDiscard).not.toHaveBeenCalled();
  });

  it('has no axe violations while open', async () => {
    renderDialog({ discardConfirmOpen: true });

    // The dialog is portalled out of the render container, so the scan targets it directly.
    expect(await axe(screen.getByRole('alertdialog'))).toHaveNoViolations();
  });
});
