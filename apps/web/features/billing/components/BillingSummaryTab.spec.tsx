// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { useBillingTabActions } from '../model/billing-tab-action';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import { BillingActionPane } from './BillingActionPane';
import { BillingSummaryTab } from './BillingSummaryTab';

const api = vi.hoisted(() => ({
  createPaymentLink: vi.fn(),
  reactivateBillingSubscription: vi.fn(),
  reportPaymentReturn: vi.fn(),
  getBillingSummary: vi.fn(),
}));
vi.mock('@/features/billing/api/billing', () => api);
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const TALK = '/ikaro/booking';
const CHARGE_ID = makeOpenCharge().id;
const SUMMARY_KEY = ['billing', 'summary', 't-1'];

// The query client of the tab under test, so a spec can seed or watch it.
let client: QueryClient;

// The tab with the real host and pane, the way BillingTabs wires them.
function Harness({
  summary,
  onSelectTab,
  talkToUsHref = TALK,
}: Readonly<{
  summary: BillingSummaryReadyResponse;
  onSelectTab?: (tab: string) => void;
  talkToUsHref?: string | null;
}>): React.JSX.Element {
  const [queryClient] = useState(() => {
    client = makeTestQueryClient();
    client.setQueryData(SUMMARY_KEY, summary);
    return client;
  });
  const { actions, changeHandlers } = useBillingTabActions();
  // Stable across renders, like BillingTabs' `useCallback`: an unstable one re-registers forever.
  const fallbackSelect = useMemo(() => vi.fn(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <BillingSummaryTab
        summary={summary}
        onSelectTab={onSelectTab ?? fallbackSelect}
        onActionChange={changeHandlers.summary}
        talkToUsHref={talkToUsHref}
      />
      <BillingActionPane action={actions.summary ?? null} />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.sessionStorage.clear();
  globalThis.history.replaceState(null, '', '/dashboard/billing');
  api.getBillingSummary.mockResolvedValue(makeBillingSummary());
});

function paneLabels(): string[] {
  return Array.from(
    screen.getByTestId('action-pane-desktop').querySelectorAll('button, a'),
    (element) => element.textContent ?? '',
  );
}

// A page left open across a date change keeps counting from the day it was opened unless the clock moves.
describe('BillingSummaryTab clock', () => {
  afterEach(() => vi.useRealTimers());

  it('moves the trial countdown on when the page stays open across midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T15:00:00.000Z'));
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          status: 'TRIALING',
          trialEndsAt: '2026-12-03T20:00:00.000Z',
        })}
      />,
    );
    expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent(
      'Faltam 3 dias do seu teste gratuito',
    );

    act(() => {
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    });

    expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent(
      'Faltam 2 dias do seu teste gratuito',
    );
  });
});

describe('BillingSummaryTab action pane per state', () => {
  // A scheduled cancel's undo depends on the clock: pin it before the date of the rows below.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-01T12:00:00.000Z'));
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    ['active, nothing open', {}, ['Falar com a gente', 'Cancelar assinatura']],
    [
      'trial, plan not confirmed',
      { status: 'TRIALING' as const, planConfirmationRequired: true, hasEverPaid: false },
      ['Confirmar plano', 'Falar com a gente', 'Cancelar assinatura'],
    ],
    [
      'suspended, non-payment, nothing open',
      { status: 'SUSPENDED' as const, suspensionReason: 'NON_PAYMENT' as const, canCancel: false },
      ['Falar com a gente'],
    ],
    [
      'an open charge with a live link',
      { openCharge: makeOpenCharge() },
      ['Pagar agora', 'Falar com a gente', 'Cancelar assinatura'],
    ],
    [
      'a scheduled cancel: the undo, and no second cancel',
      { cancelAt: '2026-11-10T02:59:59.999Z', canCancel: false },
      ['Reativar assinatura', 'Falar com a gente'],
    ],
    [
      'a canceled suspension with no charge',
      { status: 'SUSPENDED' as const, suspensionReason: 'CANCELED' as const, canCancel: false },
      ['Reativar assinatura', 'Falar com a gente'],
    ],
    [
      'suspended by Ikaro: no reactivation, no cancel',
      { status: 'SUSPENDED' as const, suspensionReason: 'OPERATOR' as const, canCancel: false },
      ['Falar com a gente'],
    ],
    ['exempt', { exempt: true, canCancel: false }, []],
  ])('%s', (_name, summary, expected) => {
    renderWithIntl(<Harness summary={makeBillingSummary(summary)} />);

    if (expected.length === 0) {
      expect(screen.queryByTestId('action-pane-desktop')).not.toBeInTheDocument();
    } else {
      expect(paneLabels()).toEqual(expected);
    }
  });

  it('is in English too', () => {
    renderWithIntl(<Harness summary={makeBillingSummary({ openCharge: makeOpenCharge() })} />, {
      locale: 'en',
    });

    expect(paneLabels()).toEqual(['Pay now', 'Talk to us', 'Cancel subscription']);
  });
});

const STATIC_LOCATION = { ...globalThis.location };
const URL_OF_THE_PROVIDER = 'https://pay.example.com/i/abc';
const assign = vi.fn();

function paneButton(name: string): HTMLElement {
  return within(screen.getByTestId('action-pane-desktop')).getByRole('button', { name });
}

describe('BillingSummaryTab paying (UC-119)', () => {
  beforeEach(() => {
    vi.stubGlobal('location', { ...STATIC_LOCATION, assign });
    api.createPaymentLink.mockResolvedValue({
      status: 'PENDING',
      paymentUrl: URL_OF_THE_PROVIDER,
      expiresAt: null,
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('opens the hosted page of the open charge from "Pagar agora"', async () => {
    renderWithIntl(<Harness summary={makeBillingSummary({ openCharge: makeOpenCharge() })} />);

    await userEvent.click(paneButton('Pagar agora'));

    await waitFor(() => expect(assign).toHaveBeenCalledWith(URL_OF_THE_PROVIDER));
    expect(api.createPaymentLink).toHaveBeenCalledOnce();
    expect(api.createPaymentLink.mock.calls[0]?.[0]).toBe(CHARGE_ID);
  });

  it.each([
    ['past due (01c)', { status: 'PAST_DUE' as const }, { status: 'OVERDUE' as const }],
    [
      'suspended for non-payment (01d)',
      { status: 'SUSPENDED' as const, suspensionReason: 'NON_PAYMENT' as const, canCancel: false },
      { kind: 'RECOVERY' as const },
    ],
    [
      'suspended, payment reversed (01m)',
      { status: 'SUSPENDED' as const, suspensionReason: 'PAYMENT_REVERSED' as const },
      { kind: 'RECOVERY' as const },
    ],
  ])('pays the open charge of %s with its own id', async (_name, summary, charge) => {
    const openCharge = makeOpenCharge({ id: '10000000-0000-4000-8000-0000000000aa', ...charge });
    renderWithIntl(<Harness summary={makeBillingSummary({ ...summary, openCharge })} />);

    await userEvent.click(paneButton('Pagar agora'));

    await waitFor(() => expect(api.createPaymentLink).toHaveBeenCalledOnce());
    expect(api.createPaymentLink.mock.calls[0]?.[0]).toBe(openCharge.id);
  });

  it('regenerates an expired link with the same call, from "Gerar novo link" (01j)', async () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({ openCharge: makeOpenCharge({ hasPaymentLink: false }) })}
      />,
    );

    await userEvent.click(paneButton('Gerar novo link'));

    await waitFor(() => expect(assign).toHaveBeenCalledWith(URL_OF_THE_PROVIDER));
    expect(screen.getByTestId('billing-notice-link-expired')).toBeInTheDocument();
  });

  it('refreshes to the paid state without leaving the page when the charge was paid meanwhile', async () => {
    api.createPaymentLink.mockResolvedValue({ status: 'PAID', paymentUrl: null, expiresAt: null });
    renderWithIntl(<Harness summary={makeBillingSummary({ openCharge: makeOpenCharge() })} />);
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await userEvent.click(paneButton('Pagar agora'));

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: SUMMARY_KEY }));
    expect(assign).not.toHaveBeenCalled();
    expect(screen.queryByTestId('billing-pay-feedback')).not.toBeInTheDocument();
  });

  it('draws a link still being created as a disabled button that makes no call (named)', async () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          openCharge: makeOpenCharge({ hasPaymentLink: false, paymentLinkExpiresAt: null }),
        })}
      />,
    );

    const button = paneButton('Preparando o link…');
    await userEvent.click(button);

    expect(button).toBeDisabled();
    expect(api.createPaymentLink).not.toHaveBeenCalled();
    expect(screen.getByTestId('billing-notice-link-preparing')).toHaveTextContent('preparando');
  });

  it('says it could not open the page and keeps the button enabled when the provider is unavailable', async () => {
    api.createPaymentLink.mockRejectedValue(
      new ApiError(503, 'x', { code: 'BILLING_PROVIDER_UNAVAILABLE' }),
    );
    renderWithIntl(<Harness summary={makeBillingSummary({ openCharge: makeOpenCharge() })} />);

    await userEvent.click(paneButton('Pagar agora'));

    const [message] = await screen.findAllByTestId('billing-pay-feedback');
    expect(message).toHaveTextContent('Não foi possível abrir a página de pagamento');
    expect(message).toHaveTextContent('O provedor de pagamento está indisponível');
    expect(paneButton('Pagar agora')).toBeEnabled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('explains a charge that can no longer be paid and reads the summary again', async () => {
    api.createPaymentLink.mockRejectedValue(
      new ApiError(409, 'x', { code: 'BILLING_CHARGE_NOT_PAYABLE' }),
    );
    renderWithIntl(<Harness summary={makeBillingSummary({ openCharge: makeOpenCharge() })} />);
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await userEvent.click(paneButton('Pagar agora'));

    const [message] = await screen.findAllByTestId('billing-pay-feedback');
    expect(message).toHaveTextContent('Esta cobrança não pode mais ser paga');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: SUMMARY_KEY });
  });

  it('sends the manager to the Dados tab when the billing address is missing', async () => {
    api.createPaymentLink.mockRejectedValue(
      new ApiError(422, 'x', { code: 'BILLING_ADDRESS_REQUIRED' }),
    );
    const onSelectTab = vi.fn();
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({ openCharge: makeOpenCharge() })}
        onSelectTab={onSelectTab}
      />,
    );

    await userEvent.click(paneButton('Pagar agora'));
    const pane = within(screen.getByTestId('action-pane-desktop'));
    await userEvent.click(await pane.findByRole('button', { name: 'Dados de cobrança' }));

    const [message] = screen.getAllByTestId('billing-pay-feedback');
    expect(message).toHaveTextContent('Informe o endereço de cobrança');
    expect(onSelectTab).toHaveBeenCalledWith('details');
  });

  it('does not show a failure for a charge that is no longer the open one', async () => {
    api.createPaymentLink.mockRejectedValue(new ApiError(500, 'x'));
    const view = renderWithIntl(
      <Harness summary={makeBillingSummary({ openCharge: makeOpenCharge() })} />,
    );
    await userEvent.click(paneButton('Pagar agora'));
    await screen.findAllByTestId('billing-pay-feedback');

    view.rerender(
      <Harness
        summary={makeBillingSummary({
          openCharge: makeOpenCharge({ id: '10000000-0000-4000-8000-0000000000bb' }),
        })}
      />,
    );

    expect(screen.queryByTestId('billing-pay-feedback')).not.toBeInTheDocument();
  });
});

const SCHEDULED = { cancelAt: '2026-11-10T02:59:59.999Z', canCancel: false };
const RECOVERY_ID = '10000000-0000-4000-8000-0000000000cc';
const RECOVERY = makeOpenCharge({ id: RECOVERY_ID, kind: 'RECOVERY' });

describe('BillingSummaryTab cancel entry and reactivation (UC-133, UC-134)', () => {
  beforeEach(() => {
    vi.stubGlobal('location', { ...STATIC_LOCATION, assign });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-11-01T12:00:00.000Z'));
    api.createPaymentLink.mockResolvedValue({
      status: 'PENDING',
      paymentUrl: URL_OF_THE_PROVIDER,
      expiresAt: null,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('links "Cancelar assinatura" to the cancel page, as the last button of the pane (named)', () => {
    renderWithIntl(<Harness summary={makeBillingSummary()} />);

    const pane = within(screen.getByTestId('action-pane-desktop'));
    const link = pane.getByRole('link', { name: 'Cancelar assinatura' });

    expect(link).toHaveAttribute('href', '/dashboard/billing/cancel');
    expect(paneLabels().at(-1)).toBe('Cancelar assinatura');
  });

  it('undoes a scheduled cancel with one POST, no payment call, and reads the summary again', async () => {
    api.reactivateBillingSubscription.mockResolvedValue({ cancelAt: null, openCharge: null });
    renderWithIntl(<Harness summary={makeBillingSummary(SCHEDULED)} />);
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await userEvent.click(paneButton('Reativar assinatura'));

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: SUMMARY_KEY }));
    expect(api.reactivateBillingSubscription).toHaveBeenCalledOnce();
    expect(api.createPaymentLink).not.toHaveBeenCalled();
    expect(screen.queryByTestId('billing-reactivate-feedback')).not.toBeInTheDocument();
  });

  it('opens the hosted page of the recovery charge after reactivating a canceled suspension', async () => {
    api.reactivateBillingSubscription.mockResolvedValue({ cancelAt: null, openCharge: RECOVERY });
    const suspended = {
      status: 'SUSPENDED' as const,
      suspensionReason: 'CANCELED' as const,
      canCancel: false,
    };
    renderWithIntl(<Harness summary={makeBillingSummary(suspended)} />);

    await userEvent.click(paneButton('Reativar assinatura'));

    await waitFor(() => expect(assign).toHaveBeenCalledWith(URL_OF_THE_PROVIDER));
    expect(api.createPaymentLink).toHaveBeenCalledOnce();
    expect(api.createPaymentLink.mock.calls[0]?.[0]).toBe(RECOVERY_ID);
  });

  it('shows the payment failure of the chain on the recovery charge and keeps it payable (named)', async () => {
    api.reactivateBillingSubscription.mockResolvedValue({ cancelAt: null, openCharge: RECOVERY });
    api.createPaymentLink.mockRejectedValue(
      new ApiError(503, 'x', { code: 'BILLING_PROVIDER_UNAVAILABLE' }),
    );
    const suspended = {
      status: 'SUSPENDED' as const,
      suspensionReason: 'CANCELED' as const,
      canCancel: false,
    };
    const view = renderWithIntl(<Harness summary={makeBillingSummary(suspended)} />);

    await userEvent.click(paneButton('Reativar assinatura'));
    // The summary now holds the recovery charge, as the invalidation brings it.
    view.rerender(<Harness summary={makeBillingSummary({ ...suspended, openCharge: RECOVERY })} />);

    const [message] = await screen.findAllByTestId('billing-pay-feedback');
    expect(message).toHaveTextContent('Não foi possível abrir a página de pagamento');
    expect(paneButton('Pagar agora')).toBeEnabled();
  });

  it.each([
    [
      'the provider is down (A3)',
      503,
      'BILLING_PROVIDER_UNAVAILABLE',
      'O provedor de pagamento está indisponível',
    ],
    [
      'the undo date passed (A7)',
      409,
      'BILLING_REACTIVATE_NOT_ALLOWED',
      'Não é possível reativar esta assinatura por aqui',
    ],
  ])(
    'shows the refusal in the pane when %s, keeps the button and reads the summary again',
    async (_n, status, code, text) => {
      api.reactivateBillingSubscription.mockRejectedValue(new ApiError(status, 'x', { code }));
      renderWithIntl(<Harness summary={makeBillingSummary(SCHEDULED)} />);
      const invalidate = vi.spyOn(client, 'invalidateQueries');

      await userEvent.click(paneButton('Reativar assinatura'));

      const [message] = await screen.findAllByTestId('billing-reactivate-feedback');
      expect(message).toHaveTextContent('Não foi possível reativar a assinatura');
      expect(message).toHaveTextContent(text);
      expect(paneButton('Reativar assinatura')).toBeEnabled();
      expect(invalidate).toHaveBeenCalledWith({ queryKey: SUMMARY_KEY });
      expect(api.createPaymentLink).not.toHaveBeenCalled();
    },
  );

  it('sends the manager to the Dados tab when reactivating needs the billing address (A6)', async () => {
    api.reactivateBillingSubscription.mockRejectedValue(
      new ApiError(422, 'x', { code: 'BILLING_ADDRESS_REQUIRED' }),
    );
    const onSelectTab = vi.fn();
    const suspended = {
      status: 'SUSPENDED' as const,
      suspensionReason: 'CANCELED' as const,
      canCancel: false,
    };
    renderWithIntl(<Harness summary={makeBillingSummary(suspended)} onSelectTab={onSelectTab} />);

    await userEvent.click(paneButton('Reativar assinatura'));
    const pane = within(screen.getByTestId('action-pane-desktop'));
    await userEvent.click(await pane.findByRole('button', { name: 'Dados de cobrança' }));

    const [message] = screen.getAllByTestId('billing-reactivate-feedback');
    expect(message).toHaveTextContent('Informe o endereço de cobrança');
    expect(onSelectTab).toHaveBeenCalledWith('details');
  });

  it('keeps "Reativar assinatura" as the retry once the summary holds the recovery charge the provider could not create (named)', async () => {
    api.reactivateBillingSubscription.mockRejectedValueOnce(
      new ApiError(503, 'x', { code: 'BILLING_PROVIDER_UNAVAILABLE' }),
    );
    const suspended = {
      status: 'SUSPENDED' as const,
      suspensionReason: 'CANCELED' as const,
      canCancel: false,
    };
    const stillPending = makeOpenCharge({
      id: RECOVERY_ID,
      kind: 'RECOVERY',
      hasPaymentLink: false,
      paymentLinkExpiresAt: null,
    });
    const view = renderWithIntl(<Harness summary={makeBillingSummary(suspended)} />);

    await userEvent.click(paneButton('Reativar assinatura'));
    await screen.findAllByTestId('billing-reactivate-feedback');
    // The refresh after the failure brings the charge the backend left PENDING for its creation retry.
    view.rerender(
      <Harness summary={makeBillingSummary({ ...suspended, openCharge: stillPending })} />,
    );

    expect(paneLabels()).not.toContain('Preparando o link…');
    expect(paneButton('Reativar assinatura')).toBeEnabled();

    // The retry: the backend returns the charge with its link created this time, and the page opens it.
    api.reactivateBillingSubscription.mockResolvedValueOnce({
      cancelAt: null,
      openCharge: makeOpenCharge({ id: RECOVERY_ID, kind: 'RECOVERY' }),
    });
    await userEvent.click(paneButton('Reativar assinatura'));

    await waitFor(() => expect(assign).toHaveBeenCalledWith(URL_OF_THE_PROVIDER));
    expect(api.reactivateBillingSubscription).toHaveBeenCalledTimes(2);
    expect(api.createPaymentLink.mock.calls[0]?.[0]).toBe(RECOVERY_ID);
  });

  it('shows the scheduled copy of a paid trial, with the date and the undo (a trial can hold a cancel)', () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          status: 'TRIALING',
          trialEndsAt: '2026-11-04T20:00:00.000Z',
          cancelAt: '2026-12-04T02:59:59.999Z',
          canCancel: false,
          firstChargePaid: true,
        })}
      />,
    );

    const notice = screen.getByTestId('billing-notice-canceling');
    expect(notice).toHaveTextContent('Cancelada — acesso até 03/12/2026');
    expect(notice).toHaveTextContent(
      'Você pode reativar a assinatura até essa data, sem pagar nada',
    );
    expect(screen.queryByTestId('billing-notice-trial')).not.toBeInTheDocument();
    expect(paneLabels()).toEqual(['Reativar assinatura', 'Falar com a gente']);
  });

  it('keeps the scheduled copy with the undo while the date is ahead, then swaps it for the deadline copy and drops the button when it is reached (named)', () => {
    vi.setSystemTime(new Date('2026-11-10T02:58:30.000Z'));
    renderWithIntl(<Harness summary={makeBillingSummary(SCHEDULED)} />);
    expect(screen.getByTestId('billing-notice-canceling')).toHaveTextContent(
      'Você pode reativar a assinatura até essa data, sem pagar nada',
    );
    expect(paneLabels()).toContain('Reativar assinatura');

    act(() => {
      // The clock hook ticks once a minute (the 409 covers the rest): the second tick is past the date.
      vi.advanceTimersByTime(120_000);
    });

    expect(screen.getByTestId('billing-notice-canceling')).toHaveTextContent(
      'O acesso terminou e a conta será suspensa em instantes',
    );
    expect(paneLabels()).toEqual(['Falar com a gente']);
  });

  it('keeps a past-due subscription on its pay state even if it holds a cancelAt', () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          status: 'PAST_DUE',
          cancelAt: '2026-11-10T02:59:59.999Z',
          openCharge: makeOpenCharge({ status: 'OVERDUE' }),
        })}
      />,
    );

    expect(screen.queryByTestId('billing-notice-canceling')).not.toBeInTheDocument();
    expect(paneLabels()[0]).toBe('Pagar agora');
  });
});

describe('BillingSummaryTab waiting for the confirmation (UC-117 A3)', () => {
  const WAITING = makeBillingSummary({
    openCharge: makeOpenCharge(),
    paymentConfirmationPending: true,
  });

  afterEach(() => vi.useRealTimers());

  it('shows the pending notice and its hint with no payment button while the page waits (01i)', () => {
    renderWithIntl(<Harness summary={WAITING} />);

    expect(screen.getByTestId('billing-notice-pending')).toHaveTextContent(
      'Aguardando a confirmação do pagamento',
    );
    expect(paneLabels()).toEqual(['Falar com a gente', 'Cancelar assinatura']);
    expect(screen.queryByTestId('billing-pane-hint')).not.toBeInTheDocument();
    expect(screen.queryByTestId('billing-notice-still-processing')).not.toBeInTheDocument();
  });

  it('ends in the calm "ainda estamos confirmando" notice with the retry and the refresh (01o)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getBillingSummary.mockResolvedValue(WAITING);
    renderWithIntl(<Harness summary={WAITING} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(screen.getByTestId('billing-notice-still-processing')).toHaveTextContent(
      'Ainda estamos confirmando o pagamento',
    );
    expect(screen.queryByTestId('billing-notice-pending')).not.toBeInTheDocument();
    expect(paneLabels()).toEqual([
      'Tentar pagar novamente',
      'Atualizar agora',
      'Falar com a gente',
      'Cancelar assinatura',
    ]);
  });

  it('refreshes from "Atualizar agora" once the wait is over', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getBillingSummary.mockResolvedValue(WAITING);
    renderWithIntl(<Harness summary={WAITING} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    api.getBillingSummary.mockClear();

    await act(async () => paneButton('Atualizar agora').click());

    expect(api.getBillingSummary).toHaveBeenCalledOnce();
  });

  it('reports the return once and shows no "Pagar agora" while it is answered (named)', async () => {
    let release: (value: unknown) => void = () => undefined;
    api.reportPaymentReturn.mockReturnValue(new Promise((resolve) => (release = resolve)));
    globalThis.history.replaceState(
      null,
      '',
      `/dashboard/billing?payment=return&charge=${CHARGE_ID}`,
    );
    const stale = makeBillingSummary({ openCharge: makeOpenCharge() });
    const view = renderWithIntl(<Harness summary={stale} />);

    expect(screen.getByTestId('billing-notice-pending')).toBeInTheDocument();
    expect(paneLabels()).toEqual(['Falar com a gente', 'Cancelar assinatura']);
    await waitFor(() => expect(api.reportPaymentReturn).toHaveBeenCalledOnce());
    expect(api.reportPaymentReturn.mock.calls[0]?.[0]).toBe(CHARGE_ID);
    expect(globalThis.location.search).toBe('');

    // The call is answered; until the fresh summary reaches the page the cached one (no pending flag)
    // must not bring "Pagar agora" back.
    let answer: (value: unknown) => void = () => undefined;
    api.getBillingSummary.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await act(async () => release({ status: 'PENDING', paymentConfirmationPending: true }));
    expect(paneLabels()).not.toContain('Pagar agora');

    // The fresh summary says the payment is pending: the page keeps waiting.
    await act(async () => answer(WAITING));
    view.rerender(<Harness summary={WAITING} />);
    expect(screen.getByTestId('billing-notice-pending')).toBeInTheDocument();
    expect(paneLabels()).toEqual(['Falar com a gente', 'Cancelar assinatura']);
  });

  it('draws no polling or pending state for an exempt account', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          exempt: true,
          canCancel: false,
          items: [],
          totalMinor: 0,
          openCharge: makeOpenCharge(),
          paymentConfirmationPending: true,
        })}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(api.getBillingSummary).not.toHaveBeenCalled();
    expect(screen.queryByTestId('action-pane-desktop')).not.toBeInTheDocument();
  });
});

describe('BillingSummaryTab content', () => {
  it('shows the plan with its prices, the total and the next due date for an active account', () => {
    renderWithIntl(<Harness summary={makeBillingSummary()} />);

    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('R$ 245,00');
    expect(screen.getAllByTestId('billing-plan-item')).toHaveLength(5);
    expect(screen.getByText('Chatbot · Básico')).toBeInTheDocument();
    expect(screen.getByTestId('billing-row-date')).toHaveTextContent('10/11/2026');
    expect(screen.getByTestId('billing-notice-next-invoice')).toHaveTextContent('31/10/2026');
  });

  it('shows "preço indisponível" for an item and a total with no price in force', () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          totalMinor: null,
          items: [{ featureKey: 'HOTSITE', tier: 'STANDARD', unitPriceMinor: null }],
        })}
      />,
    );

    expect(screen.getByTestId('billing-plan-item')).toHaveTextContent('preço indisponível');
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('preço indisponível');
  });

  it('formats money in the summary currency, not the page locale', () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          currency: 'USD',
          countryCode: 'US',
          totalMinor: 34300,
          items: [{ featureKey: 'HOTSITE', tier: 'STANDARD', unitPriceMinor: 6860 }],
        })}
      />,
    );

    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('US$');
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('343,00');
  });

  it('shows the trial countdown, the plan confirmation prompt and the first-charge note', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-23T15:00:00.000Z'));
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          status: 'TRIALING',
          hasEverPaid: false,
          firstChargePaid: false,
          planConfirmationRequired: true,
          planConfirmationFallbackAt: '2026-11-27',
          trialEndsAt: '2026-12-01T03:00:00.000Z',
          nextDueDate: null,
          nextInvoiceIssuesAt: null,
        })}
      />,
    );
    vi.useRealTimers();

    expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent(
      'Faltam 8 dias do seu teste gratuito',
    );
    expect(screen.getByTestId('billing-notice-confirm-plan')).toHaveTextContent('27/11/2026');
    expect(screen.getByTestId('billing-notice-first-charge')).toHaveTextContent('R$ 245,00');
    expect(screen.queryByTestId('billing-notice-discard')).not.toBeInTheDocument();
    expect(screen.getByTestId('billing-row-date')).toHaveTextContent('01/12/2026');
  });

  it('says "hoje" on the last day of the trial', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T15:00:00.000Z'));
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          status: 'TRIALING',
          trialEndsAt: '2026-12-01T20:00:00.000Z',
        })}
      />,
    );
    vi.useRealTimers();

    expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent('Seu teste termina hoje');
  });

  it('shows the past-due countdown to the suspension and the open charge', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-30T15:00:00.000Z'));
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          status: 'PAST_DUE',
          pastDueSince: '2026-10-21T03:00:00.000Z',
          suspendsAt: '2026-11-04T03:00:00.000Z',
          openCharge: makeOpenCharge({ status: 'OVERDUE', dueDate: '2026-10-20' }),
        })}
      />,
    );
    vi.useRealTimers();

    expect(screen.getByTestId('billing-notice-past-due')).toHaveTextContent(
      'Pagamento em atraso — faltam 5 dias para a suspensão',
    );
    expect(screen.getByTestId('billing-open-charge')).toHaveTextContent('R$ 245,00');
    expect(screen.getByText('Cobrança em atraso')).toBeInTheDocument();
  });

  it.each([
    ['NON_PAYMENT', 'Conta suspensa por falta de pagamento'],
    ['CANCELED', 'Conta suspensa por cancelamento'],
    ['PAYMENT_REVERSED', 'Conta suspensa: pagamento estornado'],
    ['OPERATOR', 'Conta suspensa pela Ikaro'],
  ] as const)('names the suspension reason %s', (reason, title) => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          status: 'SUSPENDED',
          suspensionReason: reason,
          canCancel: false,
          suspendedAt: '2026-11-02T03:00:00.000Z',
          purgeAt: '2027-05-01T03:00:00.000Z',
          hasEverPaid: true,
        })}
      />,
    );

    expect(screen.getByTestId('billing-notice-suspended')).toHaveTextContent(title);
  });

  it('states the retention with the earliest date, 180 days for a tenant that paid', () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          status: 'SUSPENDED',
          suspensionReason: 'NON_PAYMENT',
          canCancel: false,
          suspendedAt: '2026-11-02T03:00:00.000Z',
          purgeAt: '2027-05-01T03:00:00.000Z',
          hasEverPaid: true,
        })}
      />,
    );

    expect(screen.getByTestId('billing-retention')).toHaveTextContent(
      'Seus dados são mantidos por pelo menos 180 dias; depois dessa data (a partir de 01/05/2027) podem ser apagados. Antes de apagar, avisamos por e-mail com pelo menos 7 dias de antecedência.',
    );
  });

  it('quotes one month for a canceled suspension that has no charge yet', () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          status: 'SUSPENDED',
          suspensionReason: 'CANCELED',
          canCancel: false,
        })}
      />,
    );

    expect(screen.getByTestId('billing-reactivation-quote')).toHaveTextContent(
      'Um mês: R$ 245,00 (cobrado ao reativar)',
    );
  });

  it('shows the last day of access for a scheduled cancel, in the subscription zone', () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({ cancelAt: '2026-11-10T02:59:59.999Z', canCancel: false })}
      />,
    );

    expect(screen.getByTestId('billing-notice-canceling')).toHaveTextContent(
      'Cancelada — acesso até 09/11/2026',
    );
    expect(screen.getByTestId('billing-row-date')).toHaveTextContent('09/11/2026');
  });

  it('shows "aguardando a confirmação" with the suspended line only while suspended', () => {
    const pending = { openCharge: makeOpenCharge(), paymentConfirmationPending: true };
    const { unmount } = renderWithIntl(<Harness summary={makeBillingSummary(pending)} />);
    const active = screen.getByTestId('billing-notice-pending');
    expect(active).toHaveTextContent('Aguardando a confirmação do pagamento');
    expect(active).not.toHaveTextContent('volta a funcionar');
    expect(active).not.toHaveTextContent('Pagamento recebido');
    unmount();

    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          ...pending,
          status: 'SUSPENDED',
          suspensionReason: 'NON_PAYMENT',
          canCancel: false,
        })}
      />,
    );
    expect(screen.getByTestId('billing-notice-pending')).toHaveTextContent('volta a funcionar');
  });

  it('shows the expired-link and the preparing-link notices from the three link states', () => {
    const { unmount } = renderWithIntl(
      <Harness
        summary={makeBillingSummary({ openCharge: makeOpenCharge({ hasPaymentLink: false }) })}
      />,
    );
    expect(screen.getByTestId('billing-notice-link-expired')).toHaveTextContent('expirou');
    unmount();

    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          openCharge: makeOpenCharge({ hasPaymentLink: false, paymentLinkExpiresAt: null }),
        })}
      />,
    );
    expect(screen.getByTestId('billing-notice-link-preparing')).toHaveTextContent('preparando');
    expect(screen.queryByTestId('billing-notice-link-expired')).not.toBeInTheDocument();
  });

  it('announces a price change and strikes the old price', () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({
          upcomingPriceChanges: [
            {
              featureKey: 'CHATBOT',
              tier: 'BASIC',
              currentAmountMinor: 3900,
              newAmountMinor: 4900,
              effectiveFrom: '2026-12-10',
            },
          ],
        })}
      />,
    );

    expect(screen.getByTestId('billing-notice-price-change')).toHaveTextContent(
      'O valor de Chatbot (Básico) passa de R$ 39,00 para R$ 49,00 a partir de 10/12/2026.',
    );
    expect(screen.getByText('R$ 39,00')).toHaveClass('line-through');
  });

  it('shows no notice, row or card for an exempt account (the page draws the exempt notice)', () => {
    renderWithIntl(
      <Harness summary={makeBillingSummary({ exempt: true, items: [], totalMinor: 0 })} />,
    );

    expect(screen.getByTestId('billing-tab-summary')).toBeEmptyDOMElement();
  });

  it('opens the automatic-billing tab from its status row', async () => {
    const onSelectTab = vi.fn();
    renderWithIntl(<Harness summary={makeBillingSummary()} onSelectTab={onSelectTab} />);

    await userEvent.click(
      within(screen.getByTestId('billing-row-auto')).getByRole('button', { name: 'Em breve' }),
    );

    expect(onSelectTab).toHaveBeenCalledWith('automatic');
  });

  // UC-118: the link is missing because the address is, so the pane leads to the Dados tab.
  it('replaces "Preparando o link…" with the Dados button when the address is missing', async () => {
    const onSelectTab = vi.fn();
    renderWithIntl(
      <Harness
        onSelectTab={onSelectTab}
        summary={makeBillingSummary({
          addressRequired: true,
          openCharge: makeOpenCharge({ hasPaymentLink: false, paymentLinkExpiresAt: null }),
        })}
      />,
    );

    expect(screen.queryByText('Preparando o link…')).toBeNull();
    expect(screen.queryByTestId('billing-notice-link-preparing')).toBeNull();
    expect(screen.getByTestId('billing-notice-address-required')).toBeInTheDocument();
    await userEvent.click(paneButton('Dados de cobrança'));

    expect(onSelectTab).toHaveBeenCalledWith('details');
    expect(api.createPaymentLink).not.toHaveBeenCalled();
  });

  it('keeps the payment button and adds the address notice for a ready link', () => {
    renderWithIntl(
      <Harness
        summary={makeBillingSummary({ addressRequired: true, openCharge: makeOpenCharge() })}
      />,
    );

    expect(paneLabels()).toContain('Pagar agora');
    expect(screen.getByTestId('billing-notice-address-required')).toBeInTheDocument();
  });
});
