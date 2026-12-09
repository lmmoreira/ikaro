// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeBillingSummary } from '../test/billing-test-data';
import { CancelSubscriptionPage } from './CancelSubscriptionPage';

const api = vi.hoisted(() => ({
  getBillingSummary: vi.fn(),
  cancelBillingSubscription: vi.fn(),
}));
vi.mock('@/features/billing/api/billing', () => api);

const tenant = vi.hoisted(() => ({
  value: { tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' as 'MANAGER' | 'STAFF' },
}));
vi.mock('@/providers/tenant-provider', () => ({ useTenant: () => tenant.value }));

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/dashboard/billing/cancel',
  useSearchParams: () => new URLSearchParams(''),
}));

const SUMMARY_KEY = ['billing', 'summary', 't-1'];
let client: QueryClient;
let seeded: BillingSummaryReadyResponse | null = null;

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [queryClient] = React.useState(() => {
    client = makeTestQueryClient();
    if (seeded !== null) client.setQueryData(SUMMARY_KEY, seeded);
    return client;
  });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function renderPage(locale = 'pt-BR') {
  return renderWithIntl(<CancelSubscriptionPage tenantName="Lavacar BeloAuto" />, {
    locale,
    contextWrapper: Providers,
  });
}

// The four wordings (prototypes 06, 06e, 06d, 06f), each from the summary fields that choose it.
const ACTIVE = makeBillingSummary();
const PAID_TRIAL = makeBillingSummary({
  status: 'TRIALING',
  trialEndsAt: '2026-11-04T20:00:00.000Z',
  cancelEffectiveAt: '2026-12-04T02:59:59.999Z',
  firstChargePaid: true,
});
const UNPAID_TRIAL = makeBillingSummary({
  status: 'TRIALING',
  trialEndsAt: '2026-11-04T20:00:00.000Z',
  cancelEffectiveAt: null,
  firstChargePaid: false,
  hasEverPaid: false,
});
const PAST_DUE = makeBillingSummary({ status: 'PAST_DUE', cancelEffectiveAt: null });

function pane() {
  return within(screen.getByTestId('action-pane-desktop'));
}

beforeEach(() => {
  vi.clearAllMocks();
  seeded = null;
  tenant.value = { tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' };
  api.getBillingSummary.mockResolvedValue(ACTIVE);
});

describe('CancelSubscriptionPage wording', () => {
  it.each([
    [
      'ACTIVE: access to the paid-period end (06)',
      ACTIVE,
      ['Você continua usando tudo até 09/11/2026', 'Nenhum valor será reembolsado'],
    ],
    [
      'a paid trial: the end of the first paid period (06e)',
      PAID_TRIAL,
      [
        'ao fim do primeiro período pago, em 03/12/2026',
        'o teste termina em 04/11/2026 e o primeiro mês já foi pago',
        'basta reativar a assinatura antes de 03/12/2026, sem pagar nada',
      ],
    ],
    [
      'a trial with nothing paid: immediate, nothing charged (06d)',
      UNPAID_TRIAL,
      ['vale agora', 'nada foi cobrado durante o teste'],
    ],
    [
      'past due or an ended paid period: immediate, neutral (06f)',
      PAST_DUE,
      ['vale agora', 'não há período pago em andamento'],
    ],
  ])('%s', async (_name, summary, expected) => {
    api.getBillingSummary.mockResolvedValue(summary);
    renderPage();

    await screen.findByTestId('cancel-when');
    const text =
      screen.getByTestId('cancel-when').textContent +
      (screen.getByTestId('cancel-refund').textContent ?? '');
    for (const fragment of expected) expect(text).toContain(fragment);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      'Cancelar a assinatura de Lavacar BeloAuto?',
    );
  });

  it('never claims "nada foi cobrado" for a paid trial or a past-due account (named: the fields are different facts)', async () => {
    for (const summary of [PAID_TRIAL, PAST_DUE, ACTIVE]) {
      api.getBillingSummary.mockResolvedValue(summary);
      const { unmount } = renderPage();
      await screen.findByTestId('cancel-when');
      expect(document.body.textContent).not.toContain('nada foi cobrado');
      unmount();
    }
  });

  it('never contains "apagados definitivamente" or "30 e 7 dias" in any variant (named)', async () => {
    for (const summary of [ACTIVE, PAID_TRIAL, UNPAID_TRIAL, PAST_DUE]) {
      api.getBillingSummary.mockResolvedValue(summary);
      const { unmount } = renderPage();
      await screen.findByTestId('cancel-when');
      expect(document.body.textContent).not.toMatch(/apagados definitivamente|30 e 7 dias/);
      expect(screen.getByTestId('cancel-data')).toHaveTextContent('pelo menos 90 dias');
      unmount();
    }
  });

  it('is in English too', async () => {
    renderPage('en');

    await screen.findByTestId('cancel-when');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      'Cancel the subscription of Lavacar BeloAuto?',
    );
    expect(pane().getByRole('button', { name: 'Cancel subscription' })).toBeInTheDocument();
    expect(pane().getByRole('link', { name: 'Back' })).toBeInTheDocument();
  });

  it('asks the question without a name when the session carries none', async () => {
    renderWithIntl(<CancelSubscriptionPage tenantName="" />, { contextWrapper: Providers });

    await screen.findByTestId('cancel-when');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Cancelar a assinatura?');
  });
});

describe('CancelSubscriptionPage pane', () => {
  it('holds exactly "Cancelar assinatura" (destructive) and "Voltar", no caption, no "Falar com a gente", no discard link (named)', async () => {
    renderPage();
    await screen.findByTestId('cancel-when');

    const controls = Array.from(
      screen.getByTestId('action-pane-desktop').querySelectorAll('button, a'),
      (element) => element.textContent,
    );
    expect(controls).toEqual(['Cancelar assinatura', 'Voltar']);
    // Nothing but the two controls: no caption line, no help text.
    expect(screen.getByTestId('action-pane-desktop')).toHaveTextContent(
      /^Cancelar assinaturaVoltar$/,
    );
    expect(document.body.textContent).not.toMatch(/Falar com a gente|Dúvidas|descart/i);
    expect(pane().getByRole('link', { name: 'Voltar' })).toHaveAttribute(
      'href',
      '/dashboard/billing',
    );
  });
});

describe('CancelSubscriptionPage cancelling (UC-133)', () => {
  it('posts once, waits for the summary to be read again, then returns to the Resumo', async () => {
    api.cancelBillingSubscription.mockResolvedValue({ cancelAt: '2026-11-10T02:59:59.999Z' });
    renderPage();
    await screen.findByTestId('cancel-when');
    let release: (summary: BillingSummaryReadyResponse) => void = () => undefined;
    api.getBillingSummary.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );

    await userEvent.click(pane().getByRole('button', { name: 'Cancelar assinatura' }));

    await waitFor(() => expect(api.getBillingSummary).toHaveBeenCalledTimes(2));
    expect(router.push).not.toHaveBeenCalled();
    expect(api.cancelBillingSubscription).toHaveBeenCalledOnce();

    await act(async () => release(makeBillingSummary({ cancelAt: '2026-11-10T02:59:59.999Z' })));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/dashboard/billing'));
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('disables the button and says "Cancelando…" while the request runs, so a double click is one POST', async () => {
    let answer: (value: unknown) => void = () => undefined;
    api.cancelBillingSubscription.mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );
    renderPage();
    await screen.findByTestId('cancel-when');

    const confirm = pane().getByRole('button', { name: 'Cancelar assinatura' });
    await userEvent.dblClick(confirm);

    expect(pane().getByRole('button', { name: 'Cancelando…' })).toBeDisabled();
    // Both controls are off while the request runs: "Voltar" is no longer a link to leave through.
    expect(pane().getByRole('button', { name: 'Voltar' })).toBeDisabled();
    expect(pane().queryByRole('link', { name: 'Voltar' })).not.toBeInTheDocument();
    expect(api.cancelBillingSubscription).toHaveBeenCalledOnce();
    await act(async () => answer({ status: 'SUSPENDED', cancelAt: null }));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
  });

  it('still returns to the Resumo when the refetch after the cancel fails (the Resumo reports the stale reading)', async () => {
    api.cancelBillingSubscription.mockResolvedValue({ status: 'SUSPENDED', cancelAt: null });
    renderPage();
    await screen.findByTestId('cancel-when');
    api.getBillingSummary.mockRejectedValueOnce(new ApiError(500, 'x'));

    await userEvent.click(pane().getByRole('button', { name: 'Cancelar assinatura' }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/dashboard/billing'));
  });

  it.each([
    ['already cancelling (A1)', 'BILLING_ALREADY_CANCELLING'],
    ['nothing left to cancel', 'BILLING_CANCEL_NOT_ALLOWED'],
  ])('goes to the Resumo, not to an error, when the cancel was refused as %s', async (_n, code) => {
    api.cancelBillingSubscription.mockRejectedValue(new ApiError(409, 'x', { code }));
    renderPage();
    await screen.findByTestId('cancel-when');

    await userEvent.click(pane().getByRole('button', { name: 'Cancelar assinatura' }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/dashboard/billing'));
    expect(screen.queryByTestId('billing-cancel-feedback')).not.toBeInTheDocument();
  });

  it('shows another failure under the buttons, keeps the label, stays, and retries with the same button (A4)', async () => {
    api.cancelBillingSubscription.mockRejectedValueOnce(
      new ApiError(503, 'x', { code: 'BILLING_PROVIDER_UNAVAILABLE' }),
    );
    api.cancelBillingSubscription.mockResolvedValueOnce({ status: 'SUSPENDED', cancelAt: null });
    renderPage();
    await screen.findByTestId('cancel-when');

    await userEvent.click(pane().getByRole('button', { name: 'Cancelar assinatura' }));

    const [message] = await screen.findAllByTestId('billing-cancel-feedback');
    expect(message).toHaveTextContent('Não foi possível cancelar a assinatura');
    expect(message).toHaveTextContent('O provedor de pagamento está indisponível');
    expect(router.push).not.toHaveBeenCalled();
    const confirm = pane().getByRole('button', { name: 'Cancelar assinatura' });
    expect(confirm).toBeEnabled();

    await userEvent.click(confirm);

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/dashboard/billing'));
    expect(api.cancelBillingSubscription).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('billing-cancel-feedback')).not.toBeInTheDocument();
  });
});

describe('CancelSubscriptionPage states', () => {
  it.each([
    [
      'already scheduled',
      makeBillingSummary({ cancelAt: '2026-11-10T02:59:59.999Z', canCancel: false }),
    ],
    [
      'suspended',
      makeBillingSummary({
        status: 'SUSPENDED',
        suspensionReason: 'NON_PAYMENT',
        canCancel: false,
      }),
    ],
    ['exempt', makeBillingSummary({ exempt: true, canCancel: false })],
  ])(
    'replaces to the Resumo when a cancel is not possible (%s) and draws nothing',
    async (_n, summary) => {
      api.getBillingSummary.mockResolvedValue(summary);
      renderPage();

      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/dashboard/billing'));
      expect(screen.queryByTestId('cancel-when')).not.toBeInTheDocument();
      expect(screen.queryByTestId('action-pane-desktop')).not.toBeInTheDocument();
    },
  );

  it('replaces to the Resumo while the billing account is still being created', async () => {
    api.getBillingSummary.mockResolvedValue({ provisioning: true });
    renderPage();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/dashboard/billing'));
  });

  it('shows a skeleton while loading and does not redirect meanwhile', () => {
    api.getBillingSummary.mockReturnValue(new Promise(() => undefined));
    renderPage();

    expect(screen.getByTestId('billing-cancel-skeleton')).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('reports a load failure with a retry that reads again', async () => {
    api.getBillingSummary.mockRejectedValueOnce(new ApiError(500, 'x'));
    renderPage();

    const error = await screen.findByTestId('billing-cancel-load-error');
    expect(error).toHaveTextContent('Não foi possível carregar sua assinatura');
    await userEvent.click(within(error).getByRole('button', { name: 'Tentar novamente' }));

    await screen.findByTestId('cancel-when');
  });

  it('waits for a reading taken after it opened instead of drawing an older cached one (named)', async () => {
    // An earlier visit left a cached summary that says "ACTIVE"; the fresh one says a trial with nothing paid.
    seeded = ACTIVE;
    let release: (summary: BillingSummaryReadyResponse) => void = () => undefined;
    api.getBillingSummary.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );
    renderPage();

    expect(screen.getByTestId('billing-cancel-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('cancel-when')).not.toBeInTheDocument();

    await act(async () => release(UNPAID_TRIAL));
    const when = await screen.findByTestId('cancel-when');
    expect(when).toHaveTextContent('vale agora');
    expect(when).not.toHaveTextContent('Você continua usando tudo até');
  });

  it('shows the load error, never a confirmation from the cached reading, when the refresh fails, and recovers on retry (named)', async () => {
    // The cache says "an unpaid trial": a payment may have landed since, so its terms must not be offered.
    seeded = UNPAID_TRIAL;
    api.getBillingSummary.mockRejectedValueOnce(new ApiError(500, 'x'));
    renderPage();

    const error = await screen.findByTestId('billing-cancel-load-error');
    expect(error).toHaveTextContent('Não foi possível carregar sua assinatura');
    expect(screen.queryByTestId('cancel-when')).not.toBeInTheDocument();
    expect(screen.queryByTestId('action-pane-desktop')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('nada foi cobrado');

    // The retry reads again; the fresh reading (a paid trial now) is the one the page words.
    api.getBillingSummary.mockResolvedValueOnce(PAID_TRIAL);
    await userEvent.click(within(error).getByRole('button', { name: 'Tentar novamente' }));

    const when = await screen.findByTestId('cancel-when');
    expect(when).toHaveTextContent('ao fim do primeiro período pago');
    expect(screen.queryByTestId('billing-cancel-load-error')).not.toBeInTheDocument();
  });

  it('draws nothing and makes no request for a non-manager session', () => {
    tenant.value = { tenantId: 't-1', tenantSlug: 'lavacar', role: 'STAFF' };
    renderPage();

    expect(api.getBillingSummary).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cancel-when')).not.toBeInTheDocument();
    expect(screen.queryByTestId('billing-cancel-skeleton')).not.toBeInTheDocument();
  });
});
