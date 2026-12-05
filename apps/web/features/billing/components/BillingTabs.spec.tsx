// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeBillingCharge, makeBillingPlan, makeBillingSummary } from '../test/billing-test-data';
import { BillingTabs } from './BillingTabs';

const getBillingCharges = vi.hoisted(() => vi.fn());
const getBillingIdentity = vi.hoisted(() => vi.fn());
const getBillingPlan = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({
  getBillingCharges,
  getBillingIdentity,
  getBillingPlan,
  previewBillingPlan: vi.fn(),
  saveBillingPlan: vi.fn(),
  updateBillingIdentity: vi.fn(),
  getBillingSummary: vi.fn(),
  createPaymentLink: vi.fn(),
  reportPaymentReturn: vi.fn(),
}));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const search = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search.value),
}));

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderTabs(summary = makeBillingSummary(), query = '') {
  search.value = query;
  // A new element each time: React skips an update for the same element object, and the mocked
  // search params are not state.
  const ui = () => <BillingTabs summary={summary} talkToUsHref="/ikaro/booking" />;
  const result = renderWithIntl(ui(), { contextWrapper: Providers });
  return {
    ...result,
    reopen(nextQuery: string) {
      search.value = nextQuery;
      result.rerender(ui());
    },
  };
}

// The tab is written with the native History API (no server round trip): the spec watches it.
const replaceState = vi.spyOn(window.history, 'replaceState');

beforeEach(() => {
  vi.clearAllMocks();
  search.value = '';
  getBillingIdentity.mockResolvedValue({ provisioning: true });
  getBillingPlan.mockResolvedValue(makeBillingPlan());
  getBillingCharges.mockResolvedValue({
    items: [makeBillingCharge()],
    pagination: { limit: 5, offset: 0, total: 1, hasMore: false },
  });
});

describe('BillingTabs', () => {
  it('renders the five tabs and opens the Resumo by default', () => {
    renderTabs();

    const names = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(names).toEqual([
      'Resumo',
      'Plano',
      'Cobranças',
      'Dados de cobrança' + 'Dados',
      'Cobrança automática' + 'Automática',
    ]);
    expect(screen.getByRole('tab', { name: 'Resumo' })).toHaveAttribute('data-state', 'active');
    expect(screen.getByTestId('billing-tab-resumo')).toBeVisible();
  });

  it('falls back to the Resumo for an unknown ?tab= value', () => {
    renderTabs(makeBillingSummary(), 'tab=nope');

    expect(screen.getByRole('tab', { name: 'Resumo' })).toHaveAttribute('data-state', 'active');
  });

  it('deep-links ?tab=plano to the plan tab, no placeholder left', async () => {
    renderTabs(makeBillingSummary(), 'tab=plano');

    expect(screen.getByRole('tab', { name: 'Plano' })).toHaveAttribute('data-state', 'active');
    expect(screen.getByTestId('billing-tab-plano')).toBeVisible();
    expect(await screen.findByTestId('billing-plan-editor')).toBeVisible();
    expect(screen.queryByText('A escolha do plano chega em breve.')).toBeNull();
  });

  it('reads the plan only once the Plano tab has been opened', async () => {
    const view = renderTabs();
    expect(getBillingPlan).not.toHaveBeenCalled();

    view.reopen('tab=plano');

    await waitFor(() => expect(getBillingPlan).toHaveBeenCalledOnce());
  });

  it('deep-links ?tab=dados to the billing identity tab, no placeholder left', async () => {
    renderTabs(makeBillingSummary(), 'tab=dados');

    expect(screen.getByRole('tab', { name: 'Dados de cobrança' })).toHaveAttribute(
      'data-state',
      'active',
    );
    expect(screen.getByTestId('billing-tab-dados')).toBeVisible();
    expect(await screen.findByTestId('billing-provisioning')).toBeVisible();
    expect(screen.queryByText('Os dados de cobrança chegam em breve.')).toBeNull();
  });

  it('reads the identity only once the Dados tab has been opened', async () => {
    const view = renderTabs();
    expect(getBillingIdentity).not.toHaveBeenCalled();

    view.reopen('tab=dados');

    await waitFor(() => expect(getBillingIdentity).toHaveBeenCalledOnce());
  });

  it('shows Cobrança automática as "Em breve" with no button', () => {
    renderTabs(makeBillingSummary(), 'tab=automatica');

    expect(screen.getByTestId('billing-auto-soon')).toHaveTextContent('Em breve');
    expect(screen.getByTestId('billing-auto-soon')).toBeVisible();
  });

  it('writes ?tab= with the History API when a tab is chosen, never through the router', async () => {
    renderTabs();

    await userEvent.click(screen.getByRole('tab', { name: 'Cobranças' }));

    expect(replaceState).toHaveBeenCalledWith(null, '', '/dashboard/billing?tab=cobrancas');
  });

  it('goes back to the bare path for the Resumo', async () => {
    renderTabs(makeBillingSummary(), 'tab=plano');

    await userEvent.click(screen.getByRole('tab', { name: 'Resumo' }));

    expect(replaceState).toHaveBeenCalledWith(null, '', '/dashboard/billing');
  });

  it('keeps every panel mounted: only the selected one is visible', () => {
    renderTabs();

    expect(screen.getByTestId('billing-tab-cobrancas')).toBeInTheDocument();
    expect(screen.getByTestId('billing-tab-cobrancas')).not.toBeVisible();
    expect(screen.getByTestId('billing-auto-soon')).not.toBeVisible();
    expect(screen.getByTestId('billing-tab-resumo')).toBeVisible();
  });

  it('reads the history only once the Cobranças tab has been opened', async () => {
    const view = renderTabs();
    expect(getBillingCharges).not.toHaveBeenCalled();

    view.reopen('tab=cobrancas');

    expect(await screen.findByTestId('billing-charges-table')).toBeVisible();
    expect(getBillingCharges).toHaveBeenCalledOnce();

    view.reopen('');
    expect(screen.getByTestId('billing-charges-table')).not.toBeVisible();
    expect(getBillingCharges).toHaveBeenCalledOnce();
  });

  it('swaps the action pane with the tab: Resumo buttons, then no pane on a read-only tab', async () => {
    const view = renderTabs();
    const pane = () => within(screen.getByTestId('action-pane-desktop'));
    expect(pane().getByRole('link', { name: 'Falar com a gente' })).toBeInTheDocument();

    view.reopen('tab=cobrancas');

    expect(await screen.findByTestId('billing-tab-cobrancas')).toBeVisible();
    expect(screen.queryByTestId('action-pane-desktop')).not.toBeInTheDocument();
    expect(screen.queryByText('Esta aba é só leitura.')).not.toBeInTheDocument();
  });

  it('gives the tab the whole width when it has no pane, and keeps the pane column when it has one', async () => {
    const view = renderTabs();
    const grid = () => screen.getByTestId('billing-tab-resumo').closest('.grid');
    expect(grid()).toHaveClass('lg:grid-cols-[minmax(0,1fr)_22rem]');

    view.reopen('tab=cobrancas');

    await screen.findByTestId('billing-tab-cobrancas');
    expect(grid()).not.toHaveClass('lg:grid-cols-[minmax(0,1fr)_22rem]');
  });

  it('has no "Ver plano" button on the Resumo, in any state (named: the tab bar is the way)', () => {
    const states = [
      makeBillingSummary(),
      makeBillingSummary({ status: 'TRIALING', planConfirmationRequired: true }),
      makeBillingSummary({ status: 'PAST_DUE' }),
    ];
    for (const summary of states) {
      const view = renderTabs(summary);
      expect(screen.queryByRole('button', { name: 'Ver plano' })).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('opens the Plano tab from the unconfirmed trial "Confirmar plano" button', async () => {
    renderTabs(makeBillingSummary({ status: 'TRIALING', planConfirmationRequired: true }));

    await userEvent.click(
      within(screen.getByTestId('action-pane-desktop')).getByRole('button', {
        name: 'Confirmar plano',
      }),
    );

    expect(replaceState).toHaveBeenCalledWith(null, '', '/dashboard/billing?tab=plano');
  });

  it('shows only the exempt notice on every tab: no panel, no action pane', () => {
    const view = renderTabs(makeBillingSummary({ exempt: true, canCancel: false, items: [] }));
    for (const query of ['', 'tab=plano', 'tab=cobrancas', 'tab=dados', 'tab=automatica']) {
      if (query) view.reopen(query);
      expect(screen.getByTestId('billing-exempt-notice')).toBeVisible();
      expect(screen.queryByTestId('action-pane-desktop')).not.toBeInTheDocument();
      expect(screen.queryByTestId('billing-tab-resumo')).not.toBeInTheDocument();
      expect(screen.queryByText('Esta aba é só leitura.')).not.toBeInTheDocument();
      expect(screen.queryByText('Em breve')).not.toBeInTheDocument();
      expect(screen.queryByText('Nenhuma cobrança ainda.')).not.toBeInTheDocument();
    }
  });
});
