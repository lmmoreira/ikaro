// @vitest-environment jsdom
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { registeredTopbarBack, renderWithIntl } from '@/test-utils';
import { InviteForm } from './InviteForm';

const routerPush = vi.fn();
const mockInviteStaff = vi.fn();
const mockSetTopbarBadge = vi.fn();

const setOnBackOverride = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush }),
}));

vi.mock('@/features/staff/hooks/useStaff', () => ({
  useInviteStaff: () => ({
    mutateAsync: mockInviteStaff,
    isPending: false,
  }),
}));

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({
    setTopbarBadge: mockSetTopbarBadge,
    setOnBackOverride,
  }),
}));

describe('InviteForm', () => {
  function getPrimarySubmitButton() {
    return screen.getByTestId('invite-submit-desktop');
  }

  function getRoleOption(role: 'STAFF' | 'MANAGER') {
    const found = screen
      .getAllByTestId('role-option')
      .find((el) => el.getAttribute('data-role') === role);
    if (!found) throw new Error(`role-option with data-role="${role}" not found`);
    return found;
  }

  beforeEach(() => {
    routerPush.mockReset();
    mockInviteStaff.mockReset();
    mockSetTopbarBadge.mockReset();
  });

  it('renders all 4 fields with the role selector defaulting to Equipe', () => {
    renderWithIntl(<InviteForm />);

    expect(screen.getByLabelText('Nome *')).toHaveValue('');
    expect(screen.getByLabelText('Sobrenome *')).toHaveValue('');
    expect(screen.getByLabelText('E-mail *')).toHaveValue('');
    expect(getRoleOption('STAFF')).toHaveAttribute('aria-pressed', 'true');
    expect(getRoleOption('MANAGER')).toHaveAttribute('aria-pressed', 'false');
    expect(mockSetTopbarBadge).toHaveBeenCalledWith({ label: 'Equipe', tone: 'slate' });
  });

  it('shows the role badge in English too', async () => {
    const user = userEvent.setup();
    renderWithIntl(<InviteForm />, { locale: 'en' });
    expect(mockSetTopbarBadge).toHaveBeenCalledWith({ label: 'Staff', tone: 'slate' });

    await user.click(getRoleOption('MANAGER'));

    expect(mockSetTopbarBadge).toHaveBeenLastCalledWith({ label: 'Manager', tone: 'slate' });
  });

  it('clears the topbar badge when it unmounts', () => {
    const { unmount } = renderWithIntl(<InviteForm />);

    unmount();

    expect(mockSetTopbarBadge).toHaveBeenLastCalledWith(null);
  });

  it('keeps the topbar role status in sync with the selected role', async () => {
    const user = userEvent.setup();
    renderWithIntl(<InviteForm />);

    await user.click(getRoleOption('MANAGER'));

    expect(mockSetTopbarBadge).toHaveBeenLastCalledWith({ label: 'Gerente', tone: 'slate' });
    expect(getRoleOption('MANAGER')).toHaveAttribute('aria-pressed', 'true');
    expect(getRoleOption('STAFF')).toHaveAttribute('aria-pressed', 'false');
  });

  it('validates required fields inline', async () => {
    const user = userEvent.setup();
    renderWithIntl(<InviteForm />);

    await user.click(getPrimarySubmitButton());

    expect(screen.getByText('Informe o nome.')).toBeInTheDocument();
    expect(screen.getByText('Informe o sobrenome.')).toBeInTheDocument();
    expect(screen.getByText('E-mail inválido.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome *')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Nome *')).toHaveFocus();
    expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();
    expect(mockInviteStaff).not.toHaveBeenCalled();
  });

  it('marks every invalid field and focuses the first when names are empty and the e-mail is malformed', async () => {
    const user = userEvent.setup();
    renderWithIntl(<InviteForm />);

    await user.type(screen.getByLabelText('E-mail *'), 'not-an-email');
    await user.click(getPrimarySubmitButton());

    expect(screen.getByLabelText('Nome *')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Sobrenome *')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('E-mail *')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Nome *')).toHaveFocus();
    expect(mockInviteStaff).not.toHaveBeenCalled();
  });

  it('removes a field error as soon as the field is edited', async () => {
    const user = userEvent.setup();
    renderWithIntl(<InviteForm />);

    await user.click(getPrimarySubmitButton());
    await user.type(screen.getByLabelText('Nome *'), 'M');

    expect(screen.queryByText('Informe o nome.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nome *')).not.toHaveAttribute('aria-invalid');
  });

  it('submits the invite and redirects to the team list with the invited email', async () => {
    const user = userEvent.setup();
    mockInviteStaff.mockResolvedValue({ staffId: 'staff-1' });

    renderWithIntl(<InviteForm />);

    await user.type(screen.getByLabelText('Nome *'), 'Maria');
    await user.type(screen.getByLabelText('Sobrenome *'), 'Oliveira');
    await user.type(screen.getByLabelText('E-mail *'), 'maria.oliveira@gmail.com');
    await user.click(getRoleOption('MANAGER'));
    await user.click(getPrimarySubmitButton());

    expect(mockInviteStaff).toHaveBeenCalledWith({
      firstName: 'Maria',
      lastName: 'Oliveira',
      email: 'maria.oliveira@gmail.com',
      role: 'MANAGER',
    });
    expect(routerPush).toHaveBeenCalledWith('/dashboard/team?invited=maria.oliveira%40gmail.com');
  });

  it('shows the duplicate-email error inline and preserves the other fields', async () => {
    const user = userEvent.setup();
    mockInviteStaff.mockRejectedValue(
      new ApiError(409, 'Conflict', { code: 'STAFF_ALREADY_EXISTS' }),
    );

    renderWithIntl(<InviteForm />);

    await user.type(screen.getByLabelText('Nome *'), 'Maria');
    await user.type(screen.getByLabelText('Sobrenome *'), 'Oliveira');
    await user.type(screen.getByLabelText('E-mail *'), 'joao.silva@gmail.com');
    await user.click(getPrimarySubmitButton());

    expect(
      await screen.findByText(
        'Já existe um membro da equipe com este e-mail neste estabelecimento.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail *')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('E-mail *')).toHaveFocus();
    expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nome *')).toHaveValue('Maria');
    expect(screen.getByLabelText('Sobrenome *')).toHaveValue('Oliveira');
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('shows a generic fallback error for a failure with no recognizable code', async () => {
    const user = userEvent.setup();
    mockInviteStaff.mockRejectedValue(new Error('network down'));

    renderWithIntl(<InviteForm />);

    await user.type(screen.getByLabelText('Nome *'), 'Maria');
    await user.type(screen.getByLabelText('Sobrenome *'), 'Oliveira');
    await user.type(screen.getByLabelText('E-mail *'), 'maria.oliveira@gmail.com');
    await user.click(getPrimarySubmitButton());

    const feedback = await within(screen.getByTestId('action-pane-desktop')).findByTestId(
      'form-feedback',
    );
    expect(feedback).toHaveAttribute('role', 'alert');
    expect(feedback).toHaveTextContent('Algo deu errado. Tente novamente.');
    expect(screen.getByLabelText('E-mail *')).not.toHaveAttribute('aria-invalid');
  });

  it('falls back to the form-level message for a server field the form does not register', async () => {
    const user = userEvent.setup();
    mockInviteStaff.mockRejectedValue(
      new ApiError(422, 'Unprocessable', { code: 'STAFF_NAME_REQUIRED', field: 'name' }),
    );

    renderWithIntl(<InviteForm />);

    await user.type(screen.getByLabelText('Nome *'), 'Maria');
    await user.type(screen.getByLabelText('Sobrenome *'), 'Oliveira');
    await user.type(screen.getByLabelText('E-mail *'), 'maria.oliveira@gmail.com');
    await user.click(getPrimarySubmitButton());

    const feedback = await within(screen.getByTestId('action-pane-desktop')).findByTestId(
      'form-feedback',
    );
    expect(feedback).toHaveTextContent('O nome é obrigatório.');
    expect(screen.getByLabelText('Nome *')).not.toHaveAttribute('aria-invalid');
  });

  it('links Cancelar to the team list on both desktop and mobile action bars', () => {
    renderWithIntl(<InviteForm />);

    const cancelLinks = screen.getAllByRole('link', { name: 'Cancelar' });
    expect(cancelLinks).toHaveLength(2);
    for (const link of cancelLinks) {
      expect(link).toHaveAttribute('href', '/dashboard/team');
    }
  });

  it('asks before leaving when a field was edited, and keeps the values on "Continuar editando"', async () => {
    renderWithIntl(<InviteForm />);

    await userEvent.type(screen.getByLabelText('Nome *'), 'Ana');
    await userEvent.click(screen.getAllByRole('link', { name: 'Cancelar' })[0]!);

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nome *')).toHaveValue('Ana');
  });

  it('discards the edits and leaves for the team list from the dialog', async () => {
    renderWithIntl(<InviteForm />);

    await userEvent.click(getRoleOption('MANAGER'));
    await userEvent.click(screen.getAllByRole('link', { name: 'Cancelar' })[1]!);
    await userEvent.click(screen.getByRole('button', { name: 'Descartar alterações' }));

    expect(routerPush).toHaveBeenCalledWith('/dashboard/team');
  });

  it('does not ask when nothing was edited, or when an edit was reverted', async () => {
    renderWithIntl(<InviteForm />);

    await userEvent.type(screen.getByLabelText('Nome *'), 'A');
    await userEvent.clear(screen.getByLabelText('Nome *'));
    await userEvent.click(screen.getAllByRole('link', { name: 'Cancelar' })[0]!);

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });

  it('keeps the guard after a failed save', async () => {
    mockInviteStaff.mockRejectedValueOnce(
      new ApiError(500, 'Internal', { code: 'INTERNAL_ERROR' }),
    );
    renderWithIntl(<InviteForm />);

    await userEvent.type(screen.getByLabelText('Nome *'), 'Ana');
    await userEvent.type(screen.getByLabelText('Sobrenome *'), 'Silva');
    await userEvent.type(screen.getByLabelText('E-mail *'), 'ana@lavacar.com.br');
    await userEvent.click(getPrimarySubmitButton());
    await userEvent.click(screen.getAllByRole('link', { name: 'Cancelar' })[0]!);

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('puts the expiry and same-email text in the form body and no caption in the pane', () => {
    renderWithIntl(<InviteForm />);

    expect(screen.getByText(/expira em 7 dias.*mesmo endereço/)).toBeInTheDocument();
    const pane = screen.getByTestId('action-pane-desktop');
    expect(within(pane).queryByText(/expira/)).not.toBeInTheDocument();
    expect(within(pane).queryByRole('separator')).not.toBeInTheDocument();
  });

  it('says the same in English: the expiry and the same address, in the form body', () => {
    renderWithIntl(<InviteForm />, { locale: 'en' });

    expect(screen.getByText(/expires in 7 days.*same address/)).toBeInTheDocument();
    const pane = screen.getByTestId('action-pane-desktop');
    expect(within(pane).queryByText(/expires/)).not.toBeInTheDocument();
  });

  it('asks through the topbar back after an edit and does not leave', async () => {
    routerPush.mockClear();
    renderWithIntl(<InviteForm />);

    await userEvent.type(screen.getByLabelText('Nome *'), 'Ana');
    act(() => registeredTopbarBack(setOnBackOverride)());

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('leaves through the topbar back at once when nothing was edited', () => {
    routerPush.mockClear();
    renderWithIntl(<InviteForm />);

    act(() => registeredTopbarBack(setOnBackOverride)());

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(routerPush).toHaveBeenCalledWith('/dashboard/team');
  });
});
