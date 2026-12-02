// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { makeBillingQueryClient } from '../test/billing-query-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingChargeHistoryItemDto, BillingChargesResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { makeBillingCharge, makeBillingSummary } from '../test/billing-test-data';
import { BillingChargesTab } from './BillingChargesTab';

const getBillingCharges = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingCharges }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

// A spec that needs an earlier answer in the cache puts its client here before it renders.
let seededClient: QueryClient | null = null;

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => seededClient ?? makeBillingQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function page(items: BillingChargeHistoryItemDto[], offset = 0, total = items.length) {
  const response: BillingChargesResponse = {
    items,
    pagination: { limit: 5, offset, total, hasMore: offset + 5 < total },
  };
  return response;
}

function renderTab(summary = makeBillingSummary(), { enabled = true, locale = 'pt-BR' } = {}) {
  return renderWithIntl(
    <BillingChargesTab summary={summary} enabled={enabled} onActionChange={vi.fn()} />,
    { locale, contextWrapper: Providers },
  );
}

const FIRST_PAGE_KEY = ['billing', 'charges', 't-1', { limit: 5, offset: 0 }];

function seedFirstPage(response: BillingChargesResponse) {
  seededClient = makeBillingQueryClient();
  seededClient.setQueryData(FIRST_PAGE_KEY, response);
}

beforeEach(() => {
  seededClient = null;
  vi.clearAllMocks();
});

describe('BillingChargesTab', () => {
  // UC-113 A3: the page's own reads are never cached. The client has the production 30 s default, and a
  // history read a moment ago is still read again when the tab mounts.
  it('reads the history again on a visit even when it was read a moment ago', async () => {
    seedFirstPage(page([makeBillingCharge({ id: 'c-old' })]));
    getBillingCharges.mockResolvedValue(page([makeBillingCharge({ id: 'c-new' })]));
    renderTab();

    await waitFor(() => expect(getBillingCharges).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getAllByTestId('billing-charge-row')).toHaveLength(1));
  });

  // A failed refresh of a cached history keeps the rows and says so; a good retry replaces both.
  it('keeps the cached rows and says the refresh failed, with a retry that recovers', async () => {
    seedFirstPage(page([makeBillingCharge({ id: 'c-old' })]));
    getBillingCharges.mockRejectedValueOnce(new Error('down'));
    renderTab();

    const message = await screen.findByTestId('billing-charges-refresh-error');
    expect(message).toHaveTextContent('Não foi possível atualizar as cobranças');
    expect(screen.getAllByTestId('billing-charge-row')).toHaveLength(1);
    expect(screen.queryByTestId('billing-charges-error')).not.toBeInTheDocument();

    getBillingCharges.mockResolvedValue(
      page([makeBillingCharge({ id: 'c-1' }), makeBillingCharge({ id: 'c-2' })]),
    );
    await userEvent.click(within(message).getByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => expect(screen.getAllByTestId('billing-charge-row')).toHaveLength(2));
    expect(screen.queryByTestId('billing-charges-refresh-error')).not.toBeInTheDocument();
  });

  it('shows no refresh error while the reads are good', async () => {
    getBillingCharges.mockResolvedValue(page([makeBillingCharge()]));
    renderTab();

    await screen.findAllByTestId('billing-charge-row');

    expect(screen.queryByTestId('billing-charges-refresh-error')).not.toBeInTheDocument();
  });

  it('shows a skeleton before the tab is opened and does not fetch', () => {
    renderTab(makeBillingSummary(), { enabled: false });

    expect(screen.getByTestId('billing-charges-loading')).toBeInTheDocument();
    expect(getBillingCharges).not.toHaveBeenCalled();
  });

  it('shows the columns, the references, the amount and the status of each row', async () => {
    getBillingCharges.mockResolvedValue(
      page([
        makeBillingCharge(),
        makeBillingCharge({
          id: 'c-2',
          periodStart: '2026-09-10',
          dueDate: '2026-09-10',
          method: 'CARD',
          paidAt: '2026-09-10T15:00:00.000Z',
        }),
      ]),
    );
    renderTab();

    const rows = await screen.findAllByTestId('billing-charge-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('10/10/2026')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Assinatura — Outubro 2026')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Pago em 08/10/2026 · Pix')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('R$ 245,00')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Pago')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Pago em 10/09/2026 · Cartão')).toBeInTheDocument();
    for (const heading of ['Vencimento', 'Referência', 'Valor', 'Situação']) {
      expect(screen.getByRole('columnheader', { name: heading })).toBeInTheDocument();
    }
  });

  // Below `md` the header row is hidden (a hidden header leaves the accessibility tree): every cell must
  // carry its column name as screen-reader-only text, hidden again from `md` where the header applies.
  it("names each cell's column for a screen reader below md, and hides that label from md up", async () => {
    getBillingCharges.mockResolvedValue(page([makeBillingCharge()]));
    renderTab();

    const row = (await screen.findAllByTestId('billing-charge-row'))[0]!;
    const labels = Array.from(row.querySelectorAll('td > span.sr-only'));
    expect(labels.map((label) => label.textContent)).toEqual([
      'Vencimento: ',
      'Referência: ',
      'Valor: ',
      'Situação: ',
    ]);
    for (const label of labels) expect(label).toHaveClass('md:hidden');
    expect(screen.getByTestId('billing-charges-table').querySelector('thead')).toHaveClass(
      'md:table-header-group',
    );
  });

  it('labels the reference month of the first of a month correctly (no local-zone shift)', async () => {
    getBillingCharges.mockResolvedValue(page([makeBillingCharge({ periodStart: '2026-11-01' })]));
    renderTab();

    expect(await screen.findByText('Assinatura — Novembro 2026')).toBeInTheDocument();
  });

  it('shows the refunded and chargeback rows with their own detail', async () => {
    getBillingCharges.mockResolvedValue(
      page([
        makeBillingCharge({ id: 'r', status: 'REFUNDED', paidAt: null, receiptUrl: null }),
        makeBillingCharge({ id: 'c', status: 'CHARGEBACK', paidAt: null, receiptUrl: null }),
      ]),
    );
    renderTab();

    expect(await screen.findByText('Reembolsada')).toBeInTheDocument();
    expect(screen.getByText('Reembolso registrado')).toBeInTheDocument();
    expect(screen.getByText('Chargeback')).toBeInTheDocument();
    expect(screen.getByText('Contestada pelo banco')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Recibo' })).not.toBeInTheDocument();
  });

  it('draws a recovery charge with no period as "Reativação — um mês"', async () => {
    getBillingCharges.mockResolvedValue(
      page([
        makeBillingCharge({
          kind: 'RECOVERY',
          periodStart: null,
          periodEnd: null,
          status: 'PENDING',
          method: null,
          paidAt: null,
          receiptUrl: null,
        }),
      ]),
    );
    renderTab();

    expect(await screen.findByText('Reativação — um mês')).toBeInTheDocument();
    expect(screen.getByText('Aguardando pagamento')).toBeInTheDocument();
  });

  it('links the receipt of a paid charge only, in a new tab', async () => {
    getBillingCharges.mockResolvedValue(
      page([
        makeBillingCharge({ id: 'paid' }),
        makeBillingCharge({ id: 'open', status: 'PENDING', paidAt: null, receiptUrl: null }),
      ]),
    );
    renderTab();

    const link = await screen.findByRole('link', { name: 'Recibo' });
    expect(link).toHaveAttribute('href', 'https://receipts.example/charge-1');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getAllByRole('link', { name: 'Recibo' })).toHaveLength(1);
  });

  it('pages five at a time with the "1–5 de 8" label and the footnote', async () => {
    getBillingCharges.mockImplementation(({ offset }: { offset: number }) =>
      Promise.resolve(
        offset === 0
          ? page([makeBillingCharge({ id: 'a' }), makeBillingCharge({ id: 'b' })], 0, 8)
          : page([makeBillingCharge({ id: 'c' })], 5, 8),
      ),
    );
    renderTab();

    expect(await screen.findByText('1–5 de 8 cobranças')).toBeInTheDocument();
    expect(getBillingCharges).toHaveBeenCalledWith({ limit: 5, offset: 0 });
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    expect(
      screen.getByText(/Reembolsos e contestações são tratados pelo provedor/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Próxima' }));

    expect(await screen.findByText('6–8 de 8 cobranças')).toBeInTheDocument();
    expect(getBillingCharges).toHaveBeenLastCalledWith({ limit: 5, offset: 5 });
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeEnabled();
  });

  // A slow second click must not run past the last page: while the next page loads (the previous one
  // stays on screen), both pager buttons wait.
  it('disables the pager while the next page is loading, so it cannot run past the end', async () => {
    let release: (value: unknown) => void = () => undefined;
    getBillingCharges.mockImplementation(({ offset }: { offset: number }) =>
      offset === 0
        ? Promise.resolve(page([makeBillingCharge({ id: 'a' })], 0, 6))
        : new Promise((resolve) => {
            release = () => resolve(page([makeBillingCharge({ id: 'b' })], 5, 6));
          }),
    );
    renderTab();
    expect(await screen.findByText('1–5 de 6 cobranças')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Próxima' }));

    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();

    release(undefined);
    expect(await screen.findByText('6–6 de 6 cobranças')).toBeInTheDocument();
  });

  it.each([
    [
      'a trial waiting for the plan',
      { status: 'TRIALING' as const, planConfirmationRequired: true },
      'Nenhuma cobrança ainda. A primeira aparece aqui depois que você confirmar o plano.',
    ],
    [
      'a confirmed trial before the first invoice',
      { status: 'TRIALING' as const, nextInvoiceIssuesAt: '2026-11-20' },
      'Nenhuma cobrança ainda. A primeira será gerada em 20/11/2026.',
    ],
    ['an account with nothing scheduled', { nextInvoiceIssuesAt: null }, 'Nenhuma cobrança ainda.'],
  ])('shows the empty history of %s', async (_name, summary, copy) => {
    getBillingCharges.mockResolvedValue(page([]));
    renderTab(makeBillingSummary(summary));

    expect(await screen.findByTestId('billing-charges-empty')).toHaveTextContent(copy);
  });

  it('shows its own error with a retry that reads again, without touching the page', async () => {
    getBillingCharges.mockRejectedValueOnce(new Error('boom'));
    renderTab();

    expect(await screen.findByTestId('billing-charges-error')).toHaveTextContent(
      'Não foi possível carregar as cobranças',
    );

    getBillingCharges.mockResolvedValue(page([makeBillingCharge()]));
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => expect(screen.getByTestId('billing-charges-table')).toBeInTheDocument());
  });

  it('is in English too', async () => {
    getBillingCharges.mockResolvedValue(page([makeBillingCharge()]));
    renderTab(makeBillingSummary({ currency: 'BRL' }), { locale: 'en' });

    expect(await screen.findByText('Subscription — October 2026')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Receipt' })).toBeInTheDocument();
  });
});
