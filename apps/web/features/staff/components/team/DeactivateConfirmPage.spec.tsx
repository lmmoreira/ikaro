// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffResponse } from '@ikaro/types';
import { ApiError, ForbiddenError } from '@/shared/lib/api/errors';
import { renderWithIntl } from '@/test-utils';
import { DeactivateConfirmPage } from './DeactivateConfirmPage';

const routerPush = vi.fn();
const routerBack = vi.fn();
const mockDeactivateStaff = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, back: routerBack }),
}));

vi.mock('@/features/staff/hooks/useStaff', () => ({
  useDeactivateStaff: () => ({
    mutateAsync: mockDeactivateStaff,
    isPending: false,
  }),
}));

const STAFF: StaffResponse = {
  id: '30000000-0000-4000-8000-000000000002',
  email: 'rafael.costa@gmail.com',
  name: 'Rafael Costa',
  role: 'MANAGER',
  isActive: true,
  createdAt: '2026-01-02T00:00:00.000Z',
};

describe('DeactivateConfirmPage', () => {
  beforeEach(() => {
    routerPush.mockReset();
    routerBack.mockReset();
    mockDeactivateStaff.mockReset();
  });

  it('renders the member summary card and warning bullets', () => {
    renderWithIntl(<DeactivateConfirmPage staff={STAFF} />);

    expect(screen.getByText('Rafael Costa')).toBeInTheDocument();
    expect(screen.getByText('rafael.costa@gmail.com · Gerente')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Perde o acesso ao painel imediatamente (sessões já abertas expiram no próximo uso)',
      ),
    ).toBeInTheDocument();
  });

  it('holds no "revoga o acesso imediatamente" caption in the desktop pane or the mobile bar', () => {
    renderWithIntl(<DeactivateConfirmPage staff={STAFF} />);

    for (const pane of ['action-pane-desktop', 'action-pane-mobile']) {
      const scoped = within(screen.getByTestId(pane));
      expect(scoped.getByRole('button', { name: 'Confirmar desativação' })).toBeInTheDocument();
      expect(scoped.queryByText(/Esta ação revoga o acesso imediatamente/)).not.toBeInTheDocument();
    }
  });

  it('draws the error screen with no aside rail: the way back sits once, in the card', async () => {
    mockDeactivateStaff.mockRejectedValue(
      new ForbiddenError('Cannot deactivate self', { code: 'STAFF_SELF_DEACTIVATION' }),
    );
    renderWithIntl(<DeactivateConfirmPage staff={STAFF} />);

    await userEvent.click(screen.getAllByRole('button', { name: 'Confirmar desativação' })[0]);
    await screen.findByTestId('page-feedback');

    expect(document.querySelector('aside')).toBeNull();
    expect(screen.queryByTestId('action-pane-desktop')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Voltar para Equipe' })).toHaveLength(1);
  });

  it('deactivates and redirects to the team list on success', async () => {
    mockDeactivateStaff.mockResolvedValue({ staffId: STAFF.id, isActive: false });
    renderWithIntl(<DeactivateConfirmPage staff={STAFF} />);

    await userEvent.click(screen.getAllByRole('button', { name: 'Confirmar desativação' })[0]);

    expect(mockDeactivateStaff).toHaveBeenCalledWith(STAFF.id);
    expect(routerPush).toHaveBeenCalledWith('/dashboard/team');
  });

  it('shows the self-deactivation error screen based on the response code', async () => {
    mockDeactivateStaff.mockRejectedValue(
      new ForbiddenError('Cannot deactivate self', { code: 'STAFF_SELF_DEACTIVATION' }),
    );
    renderWithIntl(<DeactivateConfirmPage staff={STAFF} />);

    await userEvent.click(screen.getAllByRole('button', { name: 'Confirmar desativação' })[0]);

    const feedback = await screen.findByTestId('page-feedback');
    expect(feedback).toHaveAttribute('role', 'alert');
    expect(feedback).toHaveTextContent('Você não pode desativar sua própria conta.');
    expect(screen.queryByRole('button', { name: 'Confirmar desativação' })).not.toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('shows the last-active-manager error screen based on the response code', async () => {
    mockDeactivateStaff.mockRejectedValue(
      new ApiError(409, 'Last active manager', { code: 'STAFF_LAST_ACTIVE_MANAGER' }),
    );
    renderWithIntl(<DeactivateConfirmPage staff={STAFF} />);

    await userEvent.click(screen.getAllByRole('button', { name: 'Confirmar desativação' })[0]);

    const feedback = await screen.findByTestId('page-feedback');
    expect(feedback).toHaveAttribute('role', 'alert');
    expect(feedback).toHaveTextContent('Não é possível remover o último gerente ativo.');
    expect(screen.queryByRole('button', { name: 'Confirmar desativação' })).not.toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('shows a generic inline fallback error for a failure with no recognizable code, keeping the form visible', async () => {
    mockDeactivateStaff.mockRejectedValue(new Error('network error'));
    renderWithIntl(<DeactivateConfirmPage staff={STAFF} />);

    await userEvent.click(screen.getAllByRole('button', { name: 'Confirmar desativação' })[0]);

    const feedback = within(screen.getByTestId('action-pane-desktop')).getByTestId('form-feedback');
    expect(feedback).toHaveAttribute('role', 'alert');
    expect(feedback).toHaveTextContent('Algo deu errado. Tente novamente.');
    expect(screen.queryByTestId('page-feedback')).not.toBeInTheDocument();
    expect(screen.getByText('Rafael Costa')).toBeInTheDocument();
  });

  it('cancels back to the previous page without calling the API', async () => {
    renderWithIntl(<DeactivateConfirmPage staff={STAFF} />);

    await userEvent.click(screen.getAllByRole('button', { name: 'Cancelar' })[0]);

    expect(routerBack).toHaveBeenCalledOnce();
    expect(mockDeactivateStaff).not.toHaveBeenCalled();
  });
});
