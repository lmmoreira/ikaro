// @vitest-environment jsdom
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { useBillingTabActions } from '../model/billing-tab-action';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import { BillingActionPane } from './BillingActionPane';
import { BillingSummaryTab } from './BillingSummaryTab';

const TALK = '/ikaro/booking';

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
  const { actions, changeHandlers } = useBillingTabActions();
  // Stable across renders, like BillingTabs' `useCallback`: an unstable one re-registers forever.
  const fallbackSelect = useMemo(() => vi.fn(), []);
  return (
    <>
      <BillingSummaryTab
        summary={summary}
        onSelectTab={onSelectTab ?? fallbackSelect}
        onActionChange={changeHandlers.resumo}
        talkToUsHref={talkToUsHref}
      />
      <BillingActionPane action={actions.resumo ?? null} />
    </>
  );
}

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
  it.each([
    ['active', {}, ['Ver plano', 'Falar com a gente', 'Cancelar assinatura']],
    [
      'trial, plan not confirmed',
      { status: 'TRIALING' as const, planConfirmationRequired: true, hasEverPaid: false },
      ['Confirmar plano', 'Falar com a gente', 'Cancelar assinatura'],
    ],
    [
      'suspended, non-payment',
      { status: 'SUSPENDED' as const, suspensionReason: 'NON_PAYMENT' as const, canCancel: false },
      ['Ver plano', 'Falar com a gente'],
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

  it('switches to the Plano tab from "Ver plano"', async () => {
    const onSelectTab = vi.fn();
    renderWithIntl(<Harness summary={makeBillingSummary()} onSelectTab={onSelectTab} />);

    await userEvent.click(
      within(screen.getByTestId('action-pane-desktop')).getByRole('button', { name: 'Ver plano' }),
    );

    expect(onSelectTab).toHaveBeenCalledWith('plano');
  });

  it('is in English too', () => {
    renderWithIntl(<Harness summary={makeBillingSummary()} />, { locale: 'en' });

    expect(paneLabels()).toEqual(['View plan', 'Talk to us', 'Cancel subscription']);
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
    expect(screen.getByTestId('billing-notice-discard')).toHaveTextContent('fale com a gente');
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
      'Seus dados são mantidos por pelo menos 180 dias; depois dessa data (a partir de 01/05/2027) podem ser apagados.',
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

    expect(screen.getByTestId('billing-tab-resumo')).toBeEmptyDOMElement();
  });

  it('opens the automatic-billing tab from its status row', async () => {
    const onSelectTab = vi.fn();
    renderWithIntl(<Harness summary={makeBillingSummary()} onSelectTab={onSelectTab} />);

    await userEvent.click(
      within(screen.getByTestId('billing-row-auto')).getByRole('button', { name: 'Em breve' }),
    );

    expect(onSelectTab).toHaveBeenCalledWith('automatica');
  });
});
