// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { NavigationGuardProvider } from '@/shared/lib/unsaved-changes/navigation-guard-context';
import { ShellNavLink } from '@/shared/components/ShellNavLink';
import { ShellNavigationGuardDialog } from './ShellNavigationGuardDialog';

const push = vi.fn();
const router = { push };
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/dashboard/settings',
}));

const TITLE = 'Descartar alterações?';

// A shell item stands in for the Sidebar, BottomNav or MoreSheet: the click is what reaches the page.
function renderDialog(isDirty: boolean) {
  return renderWithIntl(
    <NavigationGuardProvider>
      <ShellNavLink href="/dashboard/team" data-testid="shell-item">
        Equipe
      </ShellNavLink>
      <ShellNavigationGuardDialog
        isDirty={isDirty}
        description="Você tem alterações não salvas nas configurações."
        confirmTestId="discard-ok"
      />
    </NavigationGuardProvider>,
  );
}

describe('ShellNavigationGuardDialog', () => {
  beforeEach(() => push.mockClear());

  it('shows nothing until a dirty shell click arrives', () => {
    renderDialog(true);

    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('asks on a dirty shell click, with the page description', async () => {
    renderDialog(true);

    await userEvent.click(screen.getByTestId('shell-item'));

    expect(screen.getByText(TITLE)).toBeInTheDocument();
    expect(
      screen.getByText('Você tem alterações não salvas nas configurações.'),
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('goes to the clicked item on "Descartar alterações"', async () => {
    renderDialog(true);
    await userEvent.click(screen.getByTestId('shell-item'));

    await userEvent.click(screen.getByTestId('discard-ok'));

    expect(push).toHaveBeenCalledWith('/dashboard/team');
  });

  it('stays on the page on "Continuar editando"', async () => {
    renderDialog(true);
    await userEvent.click(screen.getByTestId('shell-item'));

    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));

    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('lets a clean page navigate without asking', async () => {
    renderDialog(false);

    await userEvent.click(screen.getByTestId('shell-item'));

    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('has no axe violations while open', async () => {
    renderDialog(true);
    await userEvent.click(screen.getByTestId('shell-item'));

    // The dialog is portalled out of the render container, so the scan targets it directly.
    expect(await axe(screen.getByRole('alertdialog'))).toHaveNoViolations();
  });
});
