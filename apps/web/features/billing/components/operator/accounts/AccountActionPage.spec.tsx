// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeOperatorAccount, makeOperatorAccountsPage } from '../../../test/operator-test-data';
import { AccountActionPage } from './AccountActionPage';
import { pickOperatorDay } from '../pick-operator-day';

const api = vi.hoisted(() => ({
  getOperatorAccounts: vi.fn(),
  writeOperatorAccount: vi.fn(),
  deleteOperatorAccount: vi.fn(),
}));
vi.mock('@/features/billing/api/operator', () => api);

vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

vi.mock('@/shells/dashboard/components/TopbarStatusBadge', () => ({
  TopbarStatusBadge: ({ label }: { label: string }) => (
    <span data-testid="topbar-badge">{label}</span>
  ),
}));

const ID = '0197b0a0-0000-7000-8000-0000000000a1';

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderPage(
  action: 'suspend' | 'unsuspend' | 'grace' | 'exempt' | 'delete',
  account = makeOperatorAccount(),
  locale = 'pt-BR',
) {
  api.getOperatorAccounts.mockResolvedValue(makeOperatorAccountsPage([account]));
  return renderWithIntl(
    <AccountActionPage tenantId={ID} action={action} actorName="Marina Costa" />,
    { locale, contextWrapper: Providers },
  );
}

const problem = (code: string, status = 409) => new ApiError(status, 'Problem', { code });

beforeEach(() => {
  api.getOperatorAccounts.mockReset();
  api.writeOperatorAccount.mockReset();
  api.deleteOperatorAccount.mockReset();
  router.push.mockReset();
  api.writeOperatorAccount.mockResolvedValue({
    status: 'SUSPENDED',
    suspensionReason: 'OPERATOR',
    exempt: false,
    graceUntil: null,
  });
});

describe('AccountActionPage', () => {
  it('shows the account, the status badge, what the case does and who is recorded', async () => {
    renderPage('suspend');

    expect(await screen.findByText('Suspender esta conta?')).toBeInTheDocument();
    expect(screen.getByText(/Lavacar BeloAuto · @lavacar-beloauto/)).toBeInTheDocument();
    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Ativa');
    expect(screen.getByTestId('registered-as')).toHaveTextContent('Registrado como Marina Costa');
    expect(screen.queryByRole('textbox', { name: /operador|operator/i })).not.toBeInTheDocument();
  });

  it('suspends with the trimmed reason and goes back to the list with the result', async () => {
    const user = userEvent.setup();
    renderPage('suspend');
    await screen.findByText('Suspender esta conta?');

    await user.type(screen.getByTestId('operator-reason'), '  Uso indevido do hotsite  ');
    await user.click(screen.getByTestId('account-action-confirm'));

    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(api.writeOperatorAccount).toHaveBeenCalledWith('suspend', {
      tenantId: ID,
      reason: 'Uso indevido do hotsite',
      graceUntil: undefined,
      exempt: undefined,
    });
    expect(router.push).toHaveBeenCalledWith(
      expect.stringContaining('/dashboard/platform/accounts?'),
    );
    expect(router.push).toHaveBeenCalledWith(expect.stringContaining('done=suspend'));
    expect(router.push).toHaveBeenCalledWith(expect.stringContaining('name=Lavacar+BeloAuto'));
  });

  it('refuses an empty reason in the field and in the pane, and sends nothing', async () => {
    const user = userEvent.setup();
    renderPage('suspend');
    await screen.findByText('Suspender esta conta?');

    await user.type(screen.getByTestId('operator-reason'), '   ');
    await user.click(screen.getByTestId('account-action-confirm'));

    expect(await screen.findByTestId('account-action-feedback')).toHaveTextContent(
      'Não foi possível suspender',
    );
    expect(screen.getAllByText('Informe o motivo.').length).toBeGreaterThan(0);
    expect(screen.getByTestId('operator-reason')).toHaveAccessibleDescription('Informe o motivo.');
    expect(api.writeOperatorAccount).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('shows the backend’s typed refusal in the pane and stays on the page', async () => {
    const user = userEvent.setup();
    api.writeOperatorAccount.mockRejectedValue(problem('BILLING_EXEMPT_PROTECTED', 403));
    renderPage('suspend', makeOperatorAccount({ exempt: true }));
    await screen.findByText('Suspender esta conta?');

    await user.type(screen.getByTestId('operator-reason'), 'x');
    await user.click(screen.getByTestId('account-action-confirm'));

    expect(await screen.findByTestId('account-action-feedback')).toHaveTextContent(
      'Esta assinatura é isenta e não pode ser alterada desta forma.',
    );
    expect(router.push).not.toHaveBeenCalled();
  });

  it('asks for the grace date, sends the end of that day in Brasília and names the minimum', async () => {
    const user = userEvent.setup();
    renderPage(
      'grace',
      makeOperatorAccount({
        status: 'PAST_DUE',
        pastDueSince: '2026-12-02T12:00:00.000Z',
        overdueDays: 9,
      }),
    );
    await screen.findByText('Estender a carência?');

    fireEvent.click(screen.getByTestId('grace-until'));
    expect(
      within(screen.getByRole('grid')).getByRole('button', { name: /(^|\D)15(\D|$)/ }),
    ).toBeDisabled();
    expect(
      within(screen.getByRole('grid')).getByRole('button', { name: /(^|\D)16(\D|$)/ }),
    ).toBeEnabled();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.getByText(/Mínimo: 16\/12\/2026/)).toBeInTheDocument();
    pickOperatorDay('grace-until', 23);
    await user.type(screen.getByTestId('operator-reason'), 'Cliente em viagem');
    await user.click(screen.getByTestId('account-action-confirm'));

    await waitFor(() => expect(api.writeOperatorAccount).toHaveBeenCalled());
    expect(api.writeOperatorAccount).toHaveBeenCalledWith(
      'grace',
      expect.objectContaining({
        graceUntil: '2026-12-24T02:59:59.000Z',
        reason: 'Cliente em viagem',
      }),
    );
  });

  // The hint promises the end of the day in Brasília: an owner whose own tenant is in another zone gets
  // the same deadline, and the earliest day is counted in Brasília too.
  it("saves the end of the chosen day in Brasília whatever the owner's own time zone is", async () => {
    const user = userEvent.setup();
    api.getOperatorAccounts.mockResolvedValue(
      makeOperatorAccountsPage([
        makeOperatorAccount({ status: 'PAST_DUE', pastDueSince: '2026-12-02T12:00:00.000Z' }),
      ]),
    );
    renderWithIntl(<AccountActionPage tenantId={ID} action="grace" actorName="Marina Costa" />, {
      locale: 'pt-BR',
      contextWrapper: ({ children }: { readonly children: React.ReactNode }) => (
        <FormattingContext.Provider
          value={
            { locale: 'pt-BR', dateFormat: 'DD/MM/YYYY', timezone: 'Pacific/Auckland' } as never
          }
        >
          <Providers>{children}</Providers>
        </FormattingContext.Provider>
      ),
    });
    await screen.findByText('Estender a carência?');

    pickOperatorDay('grace-until', 23);
    await user.type(screen.getByTestId('operator-reason'), 'Cliente em viagem');
    await user.click(screen.getByTestId('account-action-confirm'));

    await waitFor(() => expect(api.writeOperatorAccount).toHaveBeenCalled());
    expect(api.writeOperatorAccount).toHaveBeenCalledWith(
      'grace',
      expect.objectContaining({ graceUntil: '2026-12-24T02:59:59.000Z' }),
    );
  });

  it('requires the grace date', async () => {
    const user = userEvent.setup();
    renderPage(
      'grace',
      makeOperatorAccount({ status: 'PAST_DUE', pastDueSince: '2026-12-02T12:00:00.000Z' }),
    );
    await screen.findByText('Estender a carência?');

    await user.type(screen.getByTestId('operator-reason'), 'Cliente em viagem');
    await user.click(screen.getByTestId('account-action-confirm'));

    expect(await screen.findByTestId('account-action-feedback')).toHaveTextContent(
      'Informe a data.',
    );
    expect(screen.getByTestId('grace-until')).toHaveAccessibleDescription('Informe a data.');
    expect(api.writeOperatorAccount).not.toHaveBeenCalled();
  });

  it('sets the exemption on an account that has none', async () => {
    const user = userEvent.setup();
    renderPage('exempt');
    await screen.findByText('Isentar esta conta?');

    await user.type(screen.getByTestId('operator-reason'), 'Parceiro');
    await user.click(screen.getByTestId('account-action-confirm'));

    await waitFor(() => expect(api.writeOperatorAccount).toHaveBeenCalled());
    expect(api.writeOperatorAccount).toHaveBeenCalledWith(
      'exempt',
      expect.objectContaining({ exempt: true }),
    );
    expect(router.push).toHaveBeenCalledWith(expect.stringContaining('done=exempt'));
  });

  it('clears the exemption of an exempt account, with its own question and result', async () => {
    const user = userEvent.setup();
    renderPage('exempt', makeOperatorAccount({ exempt: true }));
    await screen.findByText('Remover a isenção?');

    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Isenta');
    await user.type(screen.getByTestId('operator-reason'), 'Fim da parceria');
    await user.click(screen.getByTestId('account-action-confirm'));

    await waitFor(() => expect(api.writeOperatorAccount).toHaveBeenCalled());
    expect(api.writeOperatorAccount).toHaveBeenCalledWith(
      'exempt',
      expect.objectContaining({ exempt: false }),
    );
    expect(router.push).toHaveBeenCalledWith(expect.stringContaining('done=clearExempt'));
  });

  it('reactivates an operator suspension', async () => {
    const user = userEvent.setup();
    renderPage(
      'unsuspend',
      makeOperatorAccount({ status: 'SUSPENDED', suspensionReason: 'OPERATOR' }),
    );
    await screen.findByText('Reativar esta conta?');

    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Suspensa');
    await user.type(screen.getByTestId('operator-reason'), 'Cliente pediu');
    await user.click(screen.getByTestId('account-action-confirm'));

    await waitFor(() =>
      expect(api.writeOperatorAccount).toHaveBeenCalledWith('unsuspend', expect.anything()),
    );
  });

  it('says so when the account is not in the list', async () => {
    api.getOperatorAccounts.mockResolvedValue(makeOperatorAccountsPage([]));
    renderWithIntl(<AccountActionPage tenantId={ID} action="suspend" actorName="Marina" />, {
      contextWrapper: Providers,
    });

    expect(await screen.findByTestId('account-action-not-found')).toHaveTextContent(
      'Conta não encontrada',
    );
  });

  it('shows a retryable load error', async () => {
    api.getOperatorAccounts.mockRejectedValue(new Error('boom'));
    renderWithIntl(<AccountActionPage tenantId={ID} action="suspend" actorName="Marina" />, {
      contextWrapper: Providers,
    });

    expect(await screen.findByTestId('account-action-load-error')).toBeInTheDocument();
  });

  it('shows a skeleton while the account loads', () => {
    api.getOperatorAccounts.mockReturnValue(new Promise(() => undefined));
    renderWithIntl(<AccountActionPage tenantId={ID} action="suspend" actorName="Marina" />, {
      contextWrapper: Providers,
    });

    expect(screen.getByTestId('account-action-skeleton')).toBeInTheDocument();
  });

  it('reads the account by its id in one request, however long the list is', async () => {
    api.getOperatorAccounts.mockResolvedValueOnce({
      items: [makeOperatorAccount()],
      pagination: { limit: 1, offset: 0, total: 1, hasMore: false },
    });
    renderWithIntl(<AccountActionPage tenantId={ID} action="suspend" actorName="Marina" />, {
      contextWrapper: Providers,
    });

    expect(await screen.findByText('Suspender esta conta?')).toBeInTheDocument();
    expect(api.getOperatorAccounts).toHaveBeenCalledTimes(1);
    expect(api.getOperatorAccounts).toHaveBeenCalledWith({ tenantId: ID, limit: 1, offset: 0 });
  });

  it('speaks English in the English locale', async () => {
    renderPage('suspend', makeOperatorAccount(), 'en');

    expect(await screen.findByText('Suspend this account?')).toBeInTheDocument();
    expect(screen.getByTestId('registered-as')).toHaveTextContent('Recorded as Marina Costa');
  });
});

describe('AccountActionPage, delete (UC-147)', () => {
  const deletable = makeOperatorAccount({
    status: 'SUSPENDED',
    suspensionReason: 'OPERATOR',
    canDelete: true,
  });

  it('shows the form and the account situation in the topbar when the backend allows it', async () => {
    renderPage('delete', deletable);

    expect(await screen.findByTestId('delete-form')).toBeInTheDocument();
    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Suspensa');
    expect(screen.queryByTestId('delete-refusal')).toBeNull();
  });

  it.each([
    [
      'a purge already requested',
      {
        canDelete: true,
        purgeJob: {
          id: 'j',
          status: 'IN_PROGRESS',
          reason: 'OPERATOR_REQUEST',
          requestedAt: '2026-12-14T10:32:00.000Z',
          completedParticipants: 1,
          totalParticipants: 9,
          steps: [],
          stalled: false,
          providerIncomplete: false,
        },
      },
      'IN_PROGRESS',
    ],
    ['an exempt account', { exempt: true }, 'EXEMPT'],
    ['an active account', {}, 'NOT_SUSPENDED'],
    [
      'an account suspended for less than 24 hours',
      { status: 'SUSPENDED' as const, deleteAvailableAt: '2026-12-16T14:30:00.000Z' },
      'TOO_SOON',
    ],
  ] as const)('shows the refusal, not the form, for %s', async (_l, over, refusal) => {
    renderPage('delete', makeOperatorAccount(over as never));

    expect(await screen.findByTestId('delete-refusal')).toHaveAttribute('data-refusal', refusal);
    expect(screen.queryByTestId('delete-form')).toBeNull();
    expect(screen.getByTestId('topbar-badge')).toBeInTheDocument();
  });

  it("NEGATIVE: Ikaro's own account is refused even if the list said canDelete", async () => {
    api.getOperatorAccounts.mockResolvedValue(
      makeOperatorAccountsPage([makeOperatorAccount({ tenantId: 'own-tenant', canDelete: true })]),
    );
    renderWithIntl(<AccountActionPage tenantId="own-tenant" action="delete" actorName="M" />, {
      contextWrapper: Providers,
    });

    expect(await screen.findByTestId('delete-refusal')).toHaveAttribute('data-refusal', 'OWN');
    expect(screen.queryByTestId('delete-form')).toBeNull();
  });

  it('flips to the refusal when the backend refuses a stale list (UC-147 A8)', async () => {
    const user = userEvent.setup();
    api.deleteOperatorAccount.mockRejectedValue(problem('BILLING_PURGE_NOT_ALLOWED'));
    renderPage('delete', deletable);
    await screen.findByTestId('delete-form');
    await user.type(screen.getByTestId('delete-slug'), 'lavacar-beloauto');
    await user.type(screen.getByTestId('operator-reason'), 'Pedido do cliente');

    // The refetch that follows the refusal reads the account as it really is now.
    api.getOperatorAccounts.mockResolvedValue(
      makeOperatorAccountsPage([
        makeOperatorAccount({ status: 'SUSPENDED', deleteAvailableAt: '2026-12-16T14:30:00.000Z' }),
      ]),
    );
    await user.click(screen.getByTestId('delete-confirm'));

    expect(await screen.findByTestId('delete-refusal')).toHaveAttribute('data-refusal', 'TOO_SOON');
  });

  it('shows the not-found state for an unknown account', async () => {
    api.getOperatorAccounts.mockResolvedValue(makeOperatorAccountsPage([]));
    renderWithIntl(<AccountActionPage tenantId={ID} action="delete" actorName="M" />, {
      contextWrapper: Providers,
    });

    expect(await screen.findByTestId('account-action-not-found')).toBeInTheDocument();
  });
});
