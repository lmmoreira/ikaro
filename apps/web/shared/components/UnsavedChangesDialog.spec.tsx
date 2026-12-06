// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import type { UnsavedChangesGuard } from '@/shared/lib/unsaved-changes/use-unsaved-changes-guard';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';

function guard(overrides: Partial<UnsavedChangesGuard> = {}): UnsavedChangesGuard {
  return {
    discardConfirmOpen: true,
    closeDiscardConfirm: vi.fn(),
    handleCancelClick: vi.fn(),
    requestLeave: vi.fn(),
    handleConfirmDiscard: vi.fn(),
    ...overrides,
  };
}

describe('UnsavedChangesDialog', () => {
  it('shows the shared title and labels with the per-screen description', () => {
    renderWithIntl(<UnsavedChangesDialog guard={guard()} description="Você perderia o recurso." />);

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(screen.getByText('Você perderia o recurso.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continuar editando' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descartar alterações' })).toBeInTheDocument();
  });

  it('renders nothing while the guard has not opened it', () => {
    renderWithIntl(
      <UnsavedChangesDialog guard={guard({ discardConfirmOpen: false })} description="x" />,
    );

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });

  it('confirms the discard and keeps editing through the guard', async () => {
    const g = guard();
    renderWithIntl(<UnsavedChangesDialog guard={g} description="x" confirmTestId="discard-ok" />);

    await userEvent.click(screen.getByTestId('discard-ok'));
    expect(g.handleConfirmDiscard).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(g.closeDiscardConfirm).toHaveBeenCalled();
  });

  it('has no axe violations while open (the portaled dialog included)', async () => {
    renderWithIntl(<UnsavedChangesDialog guard={guard()} description="Você perderia o recurso." />);

    expect(await axe(document.body)).toHaveNoViolations();
  });
});
