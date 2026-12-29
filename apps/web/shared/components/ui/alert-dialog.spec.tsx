// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './alert-dialog';

function renderDialog(open: boolean, onAction = vi.fn(), onOpenChange = vi.fn()) {
  renderWithIntl(
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Título</AlertDialogTitle>
          <AlertDialogDescription>Descrição</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={onAction}>Confirmar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>,
  );
  return { onAction, onOpenChange };
}

describe('AlertDialog motion', () => {
  it('puts the enter and exit animation classes on the alert dialog', () => {
    renderDialog(true);

    const classes = screen.getByRole('alertdialog').className.split(' ');
    expect(classes).toEqual(
      expect.arrayContaining([
        'data-[state=open]:animate-dialog-in',
        'data-[state=closed]:animate-dialog-out',
      ]),
    );
  });
});

describe('AlertDialog', () => {
  it('renders its content when open', () => {
    renderDialog(true);

    expect(screen.getByText('Título')).toBeInTheDocument();
    expect(screen.getByText('Descrição')).toBeInTheDocument();
  });

  it('does not render its content when closed', () => {
    renderDialog(false);

    expect(screen.queryByText('Título')).not.toBeInTheDocument();
  });

  it('calls the action handler when the confirm button is clicked', async () => {
    const user = userEvent.setup();
    const { onAction } = renderDialog(true);

    await user.click(screen.getByRole('button', { name: 'Confirmar' }));

    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('calls onOpenChange(false) when the cancel button is clicked', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog(true);

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('returns focus to the opener when it is opened from state and has no AlertDialogTrigger', async () => {
    const user = userEvent.setup();
    function Parent(): React.JSX.Element {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Abrir
          </button>
          <AlertDialog open={open} onOpenChange={setOpen}>
            <AlertDialogContent>
              <AlertDialogTitle>Título</AlertDialogTitle>
              <AlertDialogDescription>Descrição</AlertDialogDescription>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
            </AlertDialogContent>
          </AlertDialog>
        </>
      );
    }
    renderWithIntl(<Parent />);
    const opener = screen.getByRole('button', { name: 'Abrir' });

    await user.click(opener);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
  });
});
