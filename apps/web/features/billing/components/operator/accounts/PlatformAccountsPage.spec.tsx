// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeOperatorAccount, makeOperatorAccountsPage } from '../../../test/operator-test-data';
import { PlatformAccountsPage } from './PlatformAccountsPage';

const api = vi.hoisted(() => ({ getOperatorAccounts: vi.fn() }));
vi.mock('@/features/billing/api/operator', () => api);

vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));

const search = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search.value),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/dashboard/platform/accounts',
}));

// A test id is static; the part that varies sits in a data attribute (E2E-3).
const byData = (testId: string, attr: string, value: string): HTMLElement => {
  const found = screen.getAllByTestId(testId).find((el) => el.getAttribute(attr) === value);
  if (found === undefined) throw new Error(`no ${testId} with ${attr}=${value}`);
  return found;
};

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const render = (locale = 'pt-BR') =>
  renderWithIntl(<PlatformAccountsPage />, { locale, contextWrapper: Providers });

// A list read answers by its filter and offset; a one-row read is a chip's count.
function answer(handlers: {
  total?: Record<string, number>;
  pages?: Record<string, ReturnType<typeof makeOperatorAccountsPage>>;
}): void {
  api.getOperatorAccounts.mockImplementation(
    async ({ status, limit, offset }: { status?: string; limit: number; offset: number }) => {
      const key = status ?? 'ALL';
      if (limit === 1) {
        return makeOperatorAccountsPage([makeOperatorAccount()], handlers.total?.[key] ?? 0);
      }
      return handlers.pages?.[`${key}:${offset}`] ?? makeOperatorAccountsPage([]);
    },
  );
}

beforeEach(() => {
  api.getOperatorAccounts.mockReset();
  search.value = '';
});

describe('PlatformAccountsPage', () => {
  it('lists the accounts with a chip per status and its count', async () => {
    answer({
      total: { ALL: 112, TRIALING: 9, ACTIVE: 86, PAST_DUE: 4, SUSPENDED: 13 },
      pages: {
        'ALL:0': makeOperatorAccountsPage(
          [
            makeOperatorAccount(),
            makeOperatorAccount({ tenantId: 't-2', name: 'AutoSpa Premium', slug: 'autospa' }),
          ],
          112,
        ),
      },
    });
    render();

    expect(await screen.findByText('AutoSpa Premium')).toBeInTheDocument();
    expect(screen.getByText('Lavacar BeloAuto')).toBeInTheDocument();
    await waitFor(() =>
      expect(byData('accounts-filter', 'data-filter', 'ALL')).toHaveTextContent('Todos (112)'),
    );
    expect(byData('accounts-filter', 'data-filter', 'TRIALING')).toHaveTextContent('Em teste (9)');
    expect(byData('accounts-filter', 'data-filter', 'ACTIVE')).toHaveTextContent('Ativas (86)');
    expect(byData('accounts-filter', 'data-filter', 'PAST_DUE')).toHaveTextContent('Em atraso (4)');
    expect(byData('accounts-filter', 'data-filter', 'SUSPENDED')).toHaveTextContent(
      'Suspensas (13)',
    );
    expect(byData('accounts-filter', 'data-filter', 'ALL')).toHaveAttribute('aria-pressed', 'true');
  });

  it('reads the chosen status from the first page again', async () => {
    const user = userEvent.setup();
    answer({
      pages: {
        'ALL:0': makeOperatorAccountsPage([makeOperatorAccount()]),
        'SUSPENDED:0': makeOperatorAccountsPage([
          makeOperatorAccount({
            tenantId: 't-9',
            name: 'Garage Lux',
            status: 'SUSPENDED',
            suspensionReason: 'NON_PAYMENT',
          }),
        ]),
      },
    });
    render();
    await screen.findByText('Lavacar BeloAuto');

    await user.click(byData('accounts-filter', 'data-filter', 'SUSPENDED'));

    expect(await screen.findByText('Garage Lux')).toBeInTheDocument();
    expect(byData('accounts-filter', 'data-filter', 'SUSPENDED')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(api.getOperatorAccounts).toHaveBeenCalledWith({
      status: 'SUSPENDED',
      limit: 25,
      offset: 0,
    });
  });

  it('pages through the list 25 at a time', async () => {
    const user = userEvent.setup();
    answer({
      pages: {
        'ALL:0': makeOperatorAccountsPage([makeOperatorAccount()], 60),
        'ALL:25': makeOperatorAccountsPage(
          [makeOperatorAccount({ tenantId: 't-26', name: 'Estética Brilho' })],
          60,
          25,
        ),
      },
    });
    render();
    await screen.findByText('Lavacar BeloAuto');

    await user.click(
      within(screen.getByRole('navigation', { name: 'Paginação das contas' })).getByRole('button', {
        name: '2',
      }),
    );

    expect(await screen.findByText('Estética Brilho')).toBeInTheDocument();
    expect(api.getOperatorAccounts).toHaveBeenCalledWith({
      status: undefined,
      limit: 25,
      offset: 25,
    });
  });

  it('shows no pagination for a single page', async () => {
    answer({ pages: { 'ALL:0': makeOperatorAccountsPage([makeOperatorAccount()]) } });
    render();
    await screen.findByText('Lavacar BeloAuto');

    expect(
      screen.queryByRole('navigation', { name: 'Paginação das contas' }),
    ).not.toBeInTheDocument();
  });

  it('says there is no suspended account and clears the filter', async () => {
    const user = userEvent.setup();
    answer({ pages: { 'ALL:0': makeOperatorAccountsPage([makeOperatorAccount()]) } });
    render();
    await screen.findByText('Lavacar BeloAuto');

    await user.click(byData('accounts-filter', 'data-filter', 'SUSPENDED'));

    expect(await screen.findByText('Nenhuma conta suspensa')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Limpar filtro' }));
    expect(await screen.findByText('Lavacar BeloAuto')).toBeInTheDocument();
  });

  it('shows skeleton rows while the first read is pending', () => {
    api.getOperatorAccounts.mockReturnValue(new Promise(() => undefined));
    render();

    expect(screen.getByTestId('accounts-skeleton')).toBeInTheDocument();
  });

  it('shows a retryable load error', async () => {
    const user = userEvent.setup();
    api.getOperatorAccounts.mockRejectedValue(new Error('boom'));
    render();

    expect(await screen.findByTestId('accounts-load-error')).toHaveTextContent(
      'Não foi possível carregar as contas',
    );
    api.getOperatorAccounts.mockResolvedValue(makeOperatorAccountsPage([makeOperatorAccount()]));
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Lavacar BeloAuto')).toBeInTheDocument();
  });

  it('acts on no row of the platform’s own tenant', async () => {
    answer({
      pages: {
        'ALL:0': makeOperatorAccountsPage([
          makeOperatorAccount({ tenantId: 'own-tenant', name: 'Ikaro', exempt: true }),
        ]),
      },
    });
    render();

    expect(await screen.findByText('Sem ações')).toBeInTheDocument();
    expect(screen.queryAllByTestId('account-action')).toHaveLength(0);
  });

  it('shows what an action just did, carried in the URL', async () => {
    search.value = 'done=suspend&name=Lavacar%20BeloAuto';
    answer({ pages: { 'ALL:0': makeOperatorAccountsPage([makeOperatorAccount()]) } });
    render();

    expect(await screen.findByTestId('accounts-done')).toHaveTextContent(
      'Lavacar BeloAuto foi suspensa. O motivo ficou registrado com o seu nome.',
    );
  });

  it('says the deletion was requested after the delete page', async () => {
    search.value = 'done=delete&name=Garage%20Lux';
    answer({ pages: { 'ALL:0': makeOperatorAccountsPage([makeOperatorAccount()]) } });
    render();

    expect(await screen.findByTestId('accounts-done')).toHaveTextContent(
      'A exclusão de Garage Lux foi solicitada. Acompanhe o andamento na lista.',
    );
  });

  it('prints the extended grace date from the URL', async () => {
    search.value = 'done=grace&name=Brilho&until=2026-12-24T02%3A59%3A59.000Z';
    answer({ pages: { 'ALL:0': makeOperatorAccountsPage([makeOperatorAccount()]) } });
    render();

    expect(await screen.findByTestId('accounts-done')).toHaveTextContent(
      'Brilho tem carência até 23/12/2026.',
    );
  });

  it("prints the grace day in Brasília whatever the owner's own time zone is", async () => {
    search.value = 'done=grace&name=Brilho&until=2026-12-24T02%3A59%3A59.000Z';
    answer({ pages: { 'ALL:0': makeOperatorAccountsPage([makeOperatorAccount()]) } });
    renderWithIntl(<PlatformAccountsPage />, {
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

    expect(await screen.findByTestId('accounts-done')).toHaveTextContent(
      'Brilho tem carência até 23/12/2026.',
    );
  });

  it('NEGATIVE: ignores an unknown `done` value instead of printing it', async () => {
    search.value = 'done=<script>&name=x';
    answer({ pages: { 'ALL:0': makeOperatorAccountsPage([makeOperatorAccount()]) } });
    render();
    await screen.findByText('Lavacar BeloAuto');

    expect(screen.queryByTestId('accounts-done')).not.toBeInTheDocument();
  });
});
