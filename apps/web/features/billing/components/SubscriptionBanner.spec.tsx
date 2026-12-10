// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { axe } from '@/axe-helper';
import { TenantProvider } from '@/providers/tenant-provider';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { BANNER_STALE_MS } from '../hooks/useBillingBannerSummary';
import { billingSummaryKey } from '../hooks/useBillingSummary';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import { DismissedBannersProvider } from './DismissedBannersProvider';
import { SubscriptionBanner } from './SubscriptionBanner';

const getBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingSummary }));

const MANAGER = 'MANAGER' as const;
const NOW = new Date('2026-10-26T15:00:00.000Z');
const TRIAL_ENDS_AT = '2026-11-04T03:00:00.000Z';

function trial(overrides: Partial<BillingSummaryReadyResponse> = {}): BillingSummaryReadyResponse {
  return makeBillingSummary({
    status: 'TRIALING',
    trialEndsAt: TRIAL_ENDS_AT,
    firstChargePaid: false,
    planConfirmationRequired: true,
    planConfirmationFallbackAt: '2026-11-01',
    nextInvoiceIssuesAt: null,
    openCharge: null,
    ...overrides,
  });
}

const PAST_DUE = makeBillingSummary({
  status: 'PAST_DUE',
  pastDueSince: '2026-10-21T03:00:00.000Z',
  suspendsAt: TRIAL_ENDS_AT,
  openCharge: makeOpenCharge({ amountMinor: 24500, dueDate: '2026-10-20', status: 'OVERDUE' }),
});

interface Setup {
  readonly client: QueryClient;
  readonly focusTarget: React.RefObject<HTMLElement | null>;
}

// The banner reads the billing area's one summary key, so a spec seeds that key with a fresh answer
// (no request) or leaves it empty and stubs the request.
function renderBanner(
  summary: BillingSummaryReadyResponse | null,
  { locale = 'pt-BR' as 'pt-BR' | 'en' } = {},
): Setup {
  const client = makeTestQueryClient();
  if (summary) client.setQueryData(billingSummaryKey('t-1'), summary);
  const focusTarget = React.createRef<HTMLElement>();
  function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
    return (
      <QueryClientProvider client={client}>
        <DismissedBannersProvider>
          <TenantProvider tenantId="t-1" tenantSlug="lavacar" role={MANAGER}>
            <main ref={focusTarget} tabIndex={-1}>
              {children}
            </main>
          </TenantProvider>
        </DismissedBannersProvider>
      </QueryClientProvider>
    );
  }
  renderWithIntl(<SubscriptionBanner returnFocusRef={focusTarget} />, {
    locale,
    contextWrapper: Providers,
  });
  return { client, focusTarget };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  getBillingSummary.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('SubscriptionBanner: the trial', () => {
  it('counts the days left and asks to confirm the plan, with the prototype’s words', () => {
    renderBanner(trial());

    const banner = screen.getByTestId('subscription-banner');
    expect(banner).toHaveAttribute('data-kind', 'PLAN_UNCONFIRMED');
    expect(banner).toHaveTextContent('Faltam 9 dias do seu teste.');
    expect(banner).toHaveTextContent('Seu período de teste gratuito termina em 04/11/2026.');
    expect(banner).toHaveTextContent('Confirme seu plano para gerarmos a primeira cobrança');
    expect(screen.getByTestId('subscription-banner-action')).toHaveTextContent('Confirmar plano');
    expect(screen.getByTestId('subscription-banner-action')).toHaveAttribute(
      'href',
      '/dashboard/billing?tab=plan',
    );
  });

  it('says when the first charge is generated once the plan is confirmed, with no button', () => {
    renderBanner(
      trial({
        planConfirmationRequired: false,
        nextInvoiceIssuesAt: '2026-10-31',
        totalMinor: 24500,
      }),
    );

    const banner = screen.getByTestId('subscription-banner');
    expect(banner).toHaveTextContent('Plano confirmado. Faltam 9 dias do seu teste.');
    expect(banner).toHaveTextContent(
      'Sua primeira cobrança, de R$ 245,00, será gerada em 31/10/2026.',
    );
    expect(screen.queryByTestId('subscription-banner-action')).toBeNull();
  });

  it('shows the open invoice with its amount and due date and a pay link to the billing page', () => {
    renderBanner(
      trial({ openCharge: makeOpenCharge({ amountMinor: 24500, dueDate: '2026-11-04' }) }),
    );

    expect(screen.getByTestId('subscription-banner')).toHaveTextContent(
      'Sua primeira cobrança de R$ 245,00 vence em 04/11/2026.',
    );
    expect(screen.getByTestId('subscription-banner-action')).toHaveTextContent('Pagar agora');
    expect(screen.getByTestId('subscription-banner-action')).toHaveAttribute(
      'href',
      '/dashboard/billing',
    );
  });

  it('links the plain countdown to the billing page', () => {
    renderBanner(trial({ planConfirmationRequired: false, nextInvoiceIssuesAt: null }));

    expect(screen.getByTestId('subscription-banner')).toHaveAttribute(
      'data-kind',
      'TRIAL_COUNTDOWN',
    );
    expect(screen.getByTestId('subscription-banner-action')).toHaveTextContent('Ver assinatura');
  });

  it('asks for the billing address, in the Dados tab, naming the end of the trial', () => {
    renderBanner(trial({ addressRequired: true }));

    const banner = screen.getByTestId('subscription-banner');
    expect(screen.getByTestId('subscription-banner-notice')).toHaveAttribute(
      'data-variant',
      'warning',
    );
    expect(banner).toHaveTextContent('Adicione seu endereço de cobrança.');
    expect(banner).toHaveTextContent('sua conta será suspensa em 04/11/2026');
    expect(screen.getByTestId('subscription-banner-action')).toHaveAttribute(
      'href',
      '/dashboard/billing?tab=details',
    );
  });

  it('warns that the trial is over when it reached its end and an invoice is open', () => {
    vi.setSystemTime(new Date('2026-11-04T10:00:00.000Z'));
    renderBanner(
      trial({
        planConfirmationRequired: false,
        openCharge: makeOpenCharge({ amountMinor: 24500, dueDate: '2026-11-04' }),
      }),
    );

    const banner = screen.getByTestId('subscription-banner');
    expect(banner).toHaveTextContent('Seu teste terminou.');
    expect(banner).toHaveTextContent('Pague a primeira cobrança de R$ 245,00');
    expect(screen.getByTestId('subscription-banner-action')).toHaveTextContent('Pagar agora');
  });

  it.each([
    ['2026-10-31T15:00:00.000Z', false],
    ['2026-11-01T15:00:00.000Z', true],
    ['2026-11-02T15:00:00.000Z', true],
  ])('on %s the suspension warning shows: %s', (now, shown) => {
    vi.setSystemTime(new Date(now));
    renderBanner(trial());

    const text = screen.getByTestId('subscription-banner').textContent ?? '';
    expect(text.includes('Sua conta será suspensa se a primeira cobrança não for paga.')).toBe(
      shown,
    );
  });

  it('says the trial ends today on its last day, with the suspension warning', () => {
    vi.setSystemTime(new Date('2026-11-03T15:00:00.000Z'));
    renderBanner(trial());

    const banner = screen.getByTestId('subscription-banner');
    expect(banner).toHaveTextContent('Seu teste termina hoje.');
    expect(banner).toHaveTextContent(
      'Sua conta será suspensa se a primeira cobrança não for paga.',
    );
  });

  it('says two days left the day before the last one', () => {
    vi.setSystemTime(new Date('2026-11-02T15:00:00.000Z'));
    renderBanner(trial());

    expect(screen.getByTestId('subscription-banner')).toHaveTextContent(
      'Faltam 2 dias do seu teste.',
    );
  });

  it.each([
    ['2026-10-31T15:00:00.000Z', false],
    ['2026-11-01T15:00:00.000Z', true],
    ['2026-11-03T15:00:00.000Z', true],
  ])('on %s the address banner shows the suspension warning: %s', (now, shown) => {
    vi.setSystemTime(new Date(now));
    renderBanner(trial({ addressRequired: true }));

    const text = screen.getByTestId('subscription-banner').textContent ?? '';
    expect(text.includes('Sua conta será suspensa se a primeira cobrança não for paga.')).toBe(
      shown,
    );
    expect(screen.getByTestId('subscription-banner')).toHaveAttribute(
      'data-kind',
      'ADDRESS_REQUIRED',
    );
  });

  it('says the trial ends today when it ends later the same local day', () => {
    vi.setSystemTime(new Date('2026-11-04T12:00:00.000Z'));
    renderBanner(trial({ trialEndsAt: '2026-11-04T20:00:00.000Z' }));

    expect(screen.getByTestId('subscription-banner')).toHaveTextContent('Seu teste termina hoje.');
    expect(screen.getByTestId('subscription-banner')).toHaveTextContent(
      'Sua conta será suspensa se a primeira cobrança não for paga.',
    );
  });
});

describe('SubscriptionBanner: past due', () => {
  it('shows the amount, the dates and a pay link, in the amber style', () => {
    renderBanner(PAST_DUE);

    const banner = screen.getByTestId('subscription-banner');
    expect(screen.getByTestId('subscription-banner-notice')).toHaveAttribute(
      'data-variant',
      'warning',
    );
    expect(banner).toHaveTextContent('Pagamento em atraso.');
    expect(banner).toHaveTextContent('pagamento de R$ 245,00 com vencimento em 20/10/2026');
    expect(banner).toHaveTextContent('acesso completo até 04/11/2026 (faltam 9 dias)');
    expect(screen.getByTestId('subscription-banner-action')).toHaveTextContent('Pagar agora');
    expect(screen.getByTestId('subscription-banner-action')).toHaveAttribute(
      'href',
      '/dashboard/billing',
    );
  });

  it('still shows the dates when the open charge is not in the answer', () => {
    renderBanner({ ...PAST_DUE, openCharge: null });

    expect(screen.getByTestId('subscription-banner')).toHaveTextContent(
      'acesso completo até 04/11/2026',
    );
  });

  it.each([
    [
      '2026-10-31T15:00:00.000Z',
      'Your account will be suspended if the first charge is not paid.',
      false,
    ],
    [
      '2026-11-01T15:00:00.000Z',
      'Your account will be suspended if the first charge is not paid.',
      true,
    ],
  ])(
    'renders the trial in English; on %s the suspension warning shows: %s',
    (now, warning, shown) => {
      vi.setSystemTime(new Date(now));
      renderBanner(trial(), { locale: 'en' });

      const banner = screen.getByTestId('subscription-banner');
      expect(banner).toHaveTextContent('days left in your trial.');
      expect(banner).toHaveTextContent('Your free trial ends on 11/04/2026.');
      expect((banner.textContent ?? '').includes(warning)).toBe(shown);
      expect(screen.getByTestId('subscription-banner-action')).toHaveTextContent('Confirm plan');
    },
  );

  it('renders in English with the plural of the days left', () => {
    vi.setSystemTime(new Date('2026-11-03T15:00:00.000Z'));
    renderBanner(PAST_DUE, { locale: 'en' });

    expect(screen.getByTestId('subscription-banner')).toHaveTextContent('Payment overdue.');
    expect(screen.getByTestId('subscription-banner')).toHaveTextContent('1 day left');
    expect(screen.getByTestId('subscription-banner-action')).toHaveTextContent('Pay now');
  });
});

describe('SubscriptionBanner: nothing to say, and fail silent', () => {
  it.each([
    ['an active account', makeBillingSummary({ status: 'ACTIVE' })],
    ['an exempt account', makeBillingSummary({ exempt: true })],
    [
      'a suspended account',
      makeBillingSummary({ status: 'SUSPENDED', suspensionReason: 'NON_PAYMENT' }),
    ],
    ['a trial whose first charge is paid', trial({ firstChargePaid: true })],
    ['a tenant with no subscription row yet', { provisioning: true } as never],
  ])('draws nothing for %s', (_name, summary) => {
    renderBanner(summary);

    expect(screen.queryByTestId('subscription-banner')).toBeNull();
  });

  it('draws nothing while the first read is on its way, and never throws', () => {
    getBillingSummary.mockReturnValue(new Promise(() => undefined));
    renderBanner(null);

    expect(screen.queryByTestId('subscription-banner')).toBeNull();
  });

  it('draws nothing when the first read fails', async () => {
    getBillingSummary.mockRejectedValue(new Error('boom'));
    const { client } = renderBanner(null);

    await waitFor(() =>
      expect(client.getQueryState(billingSummaryKey('t-1'))?.status).toBe('error'),
    );

    expect(screen.queryByTestId('subscription-banner')).toBeNull();
  });

  it('keeps the answer it already holds when a refresh fails', async () => {
    getBillingSummary.mockRejectedValue(new Error('boom'));
    const client = makeTestQueryClient();
    client.setQueryData(billingSummaryKey('t-1'), PAST_DUE, {
      updatedAt: Date.now() - BANNER_STALE_MS - 120_000,
    });
    function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
      return (
        <QueryClientProvider client={client}>
          <DismissedBannersProvider>
            <TenantProvider tenantId="t-1" tenantSlug="lavacar" role={MANAGER}>
              {children}
            </TenantProvider>
          </DismissedBannersProvider>
        </QueryClientProvider>
      );
    }
    renderWithIntl(<SubscriptionBanner returnFocusRef={React.createRef()} />, {
      contextWrapper: Providers,
    });

    await waitFor(() =>
      expect(client.getQueryState(billingSummaryKey('t-1'))?.status).toBe('error'),
    );

    expect(screen.getByTestId('subscription-banner')).toHaveAttribute('data-kind', 'PAST_DUE');
  });

  // Named negative guarantee: a notice is page content, never a live region (a hand-written
  // `role="alert"` / `role="status"` is a lint error).
  it.each([
    ['a trial', trial()],
    ['a past-due account', PAST_DUE],
    ['a missing address', trial({ addressRequired: true })],
  ])('renders no alert or status role for %s', (_name, summary) => {
    const { container } = renderBannerContainer(summary);

    expect(container.querySelector('[role="alert"], [role="status"]')).toBeNull();
  });
});

function renderBannerContainer(summary: BillingSummaryReadyResponse): { container: HTMLElement } {
  renderBanner(summary);
  return { container: screen.getByTestId('subscription-banner') };
}

describe('SubscriptionBanner: the dismiss', () => {
  it.each([
    ['a trial', trial()],
    ['a past-due account', PAST_DUE],
    ['a missing address', trial({ addressRequired: true })],
    ['an open invoice', trial({ openCharge: makeOpenCharge() })],
  ])(
    'has a button that hides the banner for %s, without asking for the summary again',
    async (_name, summary) => {
      renderBanner(summary);

      const button = screen.getByRole('button', { name: 'Dispensar aviso' });
      expect(button).toHaveAttribute('type', 'button');
      await userEvent.click(button);

      expect(screen.queryByTestId('subscription-banner')).toBeNull();
      expect(getBillingSummary).not.toHaveBeenCalled();
    },
  );

  it('moves focus to the page content so a keyboard user keeps their place', async () => {
    const { focusTarget } = renderBanner(trial());

    await userEvent.click(screen.getByTestId('subscription-banner-dismiss'));

    expect(focusTarget.current).toHaveFocus();
  });

  it.each([['{Enter}'], [' ']])(
    'hides with the keyboard (%j) and keeps focus on the page',
    async (key) => {
      const { focusTarget } = renderBanner(PAST_DUE);
      screen.getByTestId('subscription-banner-dismiss').focus();

      await userEvent.keyboard(key);

      expect(screen.queryByTestId('subscription-banner')).toBeNull();
      expect(focusTarget.current).toHaveFocus();
    },
  );

  it('shows a different kind again after another one was hidden', async () => {
    const { client } = renderBanner(trial());
    await userEvent.click(screen.getByTestId('subscription-banner-dismiss'));
    expect(screen.queryByTestId('subscription-banner')).toBeNull();

    client.setQueryData(billingSummaryKey('t-1'), PAST_DUE);

    await waitFor(() =>
      expect(screen.getByTestId('subscription-banner')).toHaveAttribute('data-kind', 'PAST_DUE'),
    );
  });

  it('is named in English', () => {
    renderBanner(trial(), { locale: 'en' });

    expect(screen.getByRole('button', { name: 'Dismiss notice' })).toBeInTheDocument();
  });
});

describe('SubscriptionBanner: accessibility', () => {
  it.each([
    ['the trial with its button', trial()],
    ['the past-due alert', PAST_DUE],
  ])('has no violations for %s', async (_name, summary) => {
    renderBanner(summary);

    expect(await axe(screen.getByTestId('subscription-banner'))).toHaveNoViolations();
  });
});
