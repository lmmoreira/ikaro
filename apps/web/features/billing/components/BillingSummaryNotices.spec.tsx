// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { createBillingFormatters } from '../model/billing-format';
import { buildBillingView } from '../model/billing-view-model';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import { BillingSummaryNotices } from './BillingSummaryNotices';

const f = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});
const NOW = new Date('2026-11-23T15:00:00.000Z');

function renderNotices(
  overrides: Parameters<typeof makeBillingSummary>[0] = {},
  options?: Parameters<typeof renderWithIntl>[1],
  now: Date = NOW,
  flow?: Parameters<typeof buildBillingView>[1],
  cancelWindowEnded = false,
) {
  const summary = makeBillingSummary(overrides);
  return renderWithIntl(
    <BillingSummaryNotices
      summary={summary}
      view={buildBillingView(summary, flow, cancelWindowEnded)}
      f={f}
      now={now}
    />,
    options,
  );
}

describe('BillingSummaryNotices', () => {
  it('draws nothing for an exempt account (the page draws its own notice)', () => {
    const { container } = renderNotices({ exempt: true, openCharge: makeOpenCharge() });

    expect(container).toBeEmptyDOMElement();
  });

  it('draws only the next-invoice line for an active account with nothing open', () => {
    renderNotices();

    expect(screen.getByTestId('billing-notice-next-invoice')).toHaveTextContent(
      'A próxima cobrança será gerada em 31/10/2026.',
    );
    expect(screen.queryByTestId('billing-notice-trial')).not.toBeInTheDocument();
    expect(screen.queryByTestId('billing-notice-past-due')).not.toBeInTheDocument();
  });

  it('draws no "talk to us to discard" line for a never-paid trial any more: the pane carries the discard (M27-S20)', () => {
    renderNotices({ status: 'TRIALING', hasEverPaid: false, canDiscard: false });

    expect(screen.queryByTestId('billing-notice-discard')).not.toBeInTheDocument();
  });

  it('draws no next-invoice line while a charge is open', () => {
    renderNotices({ openCharge: makeOpenCharge() });

    expect(screen.queryByTestId('billing-notice-next-invoice')).not.toBeInTheDocument();
  });

  it('counts the trial days in the subscription zone and says "hoje" on the last day', () => {
    const { unmount } = renderNotices({
      status: 'TRIALING',
      trialEndsAt: '2026-12-01T03:00:00.000Z',
    });
    expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent(
      'Faltam 8 dias do seu teste gratuito',
    );
    unmount();

    renderNotices({ status: 'TRIALING', trialEndsAt: '2026-11-23T20:00:00.000Z' });
    expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent('Seu teste termina hoje');
  });

  // A trial is still TRIALING for up to 24 hours after its end (3 business days with a pending
  // boleto): the countdown must say it ended, never "Falta -1 dia".
  it.each(['2026-11-22T20:00:00.000Z', '2026-11-20T20:00:00.000Z'])(
    'says the trial has ended, never a negative count, for an end of %s',
    (trialEndsAt) => {
      renderNotices({ status: 'TRIALING', trialEndsAt });

      const notice = screen.getByTestId('billing-notice-trial');
      expect(notice).toHaveTextContent('Seu teste terminou');
      expect(notice.textContent).not.toMatch(/-\d|Falta|Faltam/);
    },
  );

  // `trialEndsAt` is the tenant-local midnight that closes the trial (here 2026-11-24T00:00 in São
  // Paulo) and the backend counts the trial as ended from that instant, so the web decides on the
  // instant, not on the calendar date: on the local day of that midnight the trial is over, not
  // "termina hoje".
  describe('at the real midnight that closes the trial', () => {
    const END = '2026-11-24T03:00:00.000Z';

    it('still counts down one millisecond before the end', () => {
      renderNotices(
        { status: 'TRIALING', trialEndsAt: END },
        undefined,
        new Date('2026-11-24T02:59:59.999Z'),
      );

      expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent(
        'Falta 1 dia do seu teste gratuito',
      );
    });

    it('says the trial ended exactly at the end instant', () => {
      renderNotices({ status: 'TRIALING', trialEndsAt: END }, undefined, new Date(END));

      expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent('Seu teste terminou');
    });

    it('says the trial ended for the whole local day of the end, never "termina hoje"', () => {
      renderNotices(
        { status: 'TRIALING', trialEndsAt: END },
        undefined,
        new Date('2026-11-24T15:00:00.000Z'),
      );

      const notice = screen.getByTestId('billing-notice-trial');
      expect(notice).toHaveTextContent('Seu teste terminou');
      expect(notice).not.toHaveTextContent('termina hoje');
    });
  });

  it('uses the singular for one day left', () => {
    renderNotices({ status: 'TRIALING', trialEndsAt: '2026-11-24T20:00:00.000Z' });

    expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent(
      'Falta 1 dia do seu teste gratuito',
    );
  });

  it('asks to confirm the plan and states the automatic-invoice date', () => {
    renderNotices({
      status: 'TRIALING',
      trialEndsAt: '2026-12-01T03:00:00.000Z',
      planConfirmationRequired: true,
      planConfirmationFallbackAt: '2026-11-27',
    });

    expect(screen.getByTestId('billing-notice-confirm-plan')).toHaveTextContent(
      'Se o plano não for confirmado até 27/11/2026',
    );
  });

  // The flag stays true after the automatic invoice is issued: the invoice is what is on the page then.
  it('drops the confirmation prompt once an invoice is open, though the plan is still unconfirmed', () => {
    renderNotices({
      status: 'TRIALING',
      trialEndsAt: '2026-12-01T03:00:00.000Z',
      planConfirmationRequired: true,
      planConfirmationFallbackAt: '2026-11-01',
      firstChargePaid: false,
      openCharge: makeOpenCharge(),
    });

    expect(screen.queryByTestId('billing-notice-confirm-plan')).not.toBeInTheDocument();
    expect(screen.getByTestId('billing-notice-first-charge')).toBeInTheDocument();
  });

  it('says when the first charge is generated for a confirmed plan, and not again in the footer', () => {
    renderNotices({
      status: 'TRIALING',
      hasEverPaid: false,
      firstChargePaid: false,
      trialEndsAt: '2026-12-01T03:00:00.000Z',
      nextInvoiceIssuesAt: '2026-11-21',
    });

    expect(screen.getByTestId('billing-notice-plan-confirmed')).toHaveTextContent(
      'A primeira cobrança, de R$ 245,00, será gerada em 21/11/2026',
    );
    expect(screen.queryByTestId('billing-notice-next-invoice')).not.toBeInTheDocument();
  });

  it('shows no confirmation prompt once the plan is confirmed', () => {
    renderNotices({ status: 'TRIALING', trialEndsAt: '2026-12-01T03:00:00.000Z' });

    expect(screen.queryByTestId('billing-notice-confirm-plan')).not.toBeInTheDocument();
  });

  it('is in English too', () => {
    renderNotices(
      { status: 'TRIALING', trialEndsAt: '2026-12-01T03:00:00.000Z' },
      { locale: 'en' },
    );

    expect(screen.getByTestId('billing-notice-trial')).toHaveTextContent(
      '8 days left in your free trial',
    );
  });

  it('shows the past-due countdown, never negative once the suspension date has passed', () => {
    renderNotices({
      status: 'PAST_DUE',
      suspendsAt: '2026-11-20T03:00:00.000Z',
      openCharge: makeOpenCharge({ status: 'OVERDUE' }),
    });

    expect(screen.getByTestId('billing-notice-past-due')).toHaveTextContent(
      'a conta será suspensa hoje',
    );
  });

  it('says "Cancelada em" for a canceled suspension and "Suspensa em" for the others', () => {
    const when = { suspendedAt: '2026-11-02T03:00:00.000Z' };
    const { unmount } = renderNotices({
      status: 'SUSPENDED',
      suspensionReason: 'CANCELED',
      ...when,
    });
    expect(screen.getByTestId('billing-notice-suspended')).toHaveTextContent(
      'Cancelada em 02/11/2026.',
    );
    unmount();

    renderNotices({ status: 'SUSPENDED', suspensionReason: 'NON_PAYMENT', ...when });
    expect(screen.getByTestId('billing-notice-suspended')).toHaveTextContent(
      'Suspensa em 02/11/2026.',
    );
  });

  it('shows the retention only for a suspended account that has a clean-up date', () => {
    const { unmount } = renderNotices({ status: 'SUSPENDED', suspensionReason: 'OPERATOR' });
    expect(screen.queryByTestId('billing-retention')).not.toBeInTheDocument();
    unmount();

    renderNotices({
      status: 'SUSPENDED',
      suspensionReason: 'OPERATOR',
      purgeAt: '2027-02-01T03:00:00.000Z',
      hasEverPaid: false,
    });
    expect(screen.getByTestId('billing-retention')).toHaveTextContent(
      'pelo menos 90 dias; depois dessa data (a partir de 01/02/2027)',
    );
  });

  it('states the clean-up date alone for a discarded tenant, with no 90 or 180 days', () => {
    renderNotices({
      status: 'SUSPENDED',
      suspensionReason: 'SELF_DISCARD',
      purgeAt: '2027-02-01T03:00:00.000Z',
      hasEverPaid: false,
    });

    const retention = screen.getByTestId('billing-retention');
    expect(retention).toHaveTextContent('apagados automaticamente a partir de 01/02/2027');
    expect(retention).not.toHaveTextContent('90');
    expect(retention).not.toHaveTextContent('180');
  });

  // An operator can announce more than one price: the notice lists each, not the first only.
  it('lists every announced price change in one notice', () => {
    renderNotices({
      upcomingPriceChanges: [
        {
          featureKey: 'CHATBOT',
          tier: 'BASIC',
          currentAmountMinor: 3900,
          newAmountMinor: 4900,
          effectiveFrom: '2026-12-10',
        },
        {
          featureKey: 'BOOKING',
          tier: 'STANDARD',
          currentAmountMinor: 10900,
          newAmountMinor: 11900,
          effectiveFrom: '2027-01-10',
        },
      ],
    });

    const notice = screen.getByTestId('billing-notice-price-change');
    expect(notice).toHaveTextContent('Chatbot (Básico) passa de R$ 39,00 para R$ 49,00');
    expect(notice).toHaveTextContent('Agendamento passa de R$ 109,00 para R$ 119,00');
    expect(notice).toHaveTextContent('10/01/2027');
  });

  it('shows no price-change notice when nothing is announced', () => {
    renderNotices({ upcomingPriceChanges: [] });

    expect(screen.queryByTestId('billing-notice-price-change')).not.toBeInTheDocument();
  });

  it('does not promise reactivation on payment for an operator suspension', () => {
    renderNotices({
      status: 'SUSPENDED',
      suspensionReason: 'OPERATOR',
      canCancel: false,
      openCharge: makeOpenCharge({ kind: 'RECOVERY' }),
      paymentConfirmationPending: true,
    });

    const notice = screen.getByTestId('billing-notice-pending');
    expect(notice).toHaveTextContent('Aguardando a confirmação do pagamento');
    expect(notice).not.toHaveTextContent('volta a funcionar');
  });

  it('never says the money arrived: the pending notice only says it is waiting', () => {
    renderNotices({ openCharge: makeOpenCharge(), paymentConfirmationPending: true });

    const notice = screen.getByTestId('billing-notice-pending');
    expect(notice).toHaveTextContent('Aguardando a confirmação do pagamento');
    expect(notice.textContent).not.toMatch(/recebido|received/i);
  });

  describe('once the page stopped waiting for the confirmation (01o)', () => {
    const waiting = { openCharge: makeOpenCharge(), paymentConfirmationPending: true };
    const ended = { confirming: false, windowEnded: true };

    it('says it is still confirming, in the same calm tone, instead of the pending notice', () => {
      renderNotices(waiting, undefined, NOW, ended);

      const notice = screen.getByTestId('billing-notice-still-processing');
      expect(notice).toHaveTextContent('Ainda estamos confirmando o pagamento');
      expect(notice).toHaveTextContent(
        'Pix e boleto podem levar de alguns minutos até um dia útil',
      );
      expect(notice).toHaveAttribute('data-variant', 'info');
      expect(notice).not.toHaveAttribute('role');
      expect(screen.queryByTestId('billing-notice-pending')).not.toBeInTheDocument();
    });

    it('never calls it a failure', () => {
      renderNotices(waiting, undefined, NOW, ended);

      expect(screen.getByTestId('billing-notice-still-processing')).not.toHaveTextContent(
        /falh|erro|não conseguimos/i,
      );
    });

    it('keeps the pending notice while the wait is running', () => {
      renderNotices(waiting, undefined, NOW, { confirming: false, windowEnded: false });

      expect(screen.getByTestId('billing-notice-pending')).toBeInTheDocument();
      expect(screen.queryByTestId('billing-notice-still-processing')).not.toBeInTheDocument();
    });

    it('is in English too', () => {
      renderNotices(waiting, { locale: 'en' }, NOW, ended);

      expect(screen.getByTestId('billing-notice-still-processing')).toHaveTextContent(
        'We are still confirming the payment',
      );
    });
  });
});

describe('BillingSummaryNotices — the billing address', () => {
  const NO_LINK = { hasPaymentLink: false, paymentLinkExpiresAt: null };

  it.each([
    ['a ready link', {}],
    [
      'an expired link',
      { hasPaymentLink: false, paymentLinkExpiresAt: '2026-11-09T12:00:00.000Z' },
    ],
    ['a link still being prepared', NO_LINK],
  ])('adds the address notice next to %s', (_name, charge) => {
    renderNotices({ addressRequired: true, openCharge: makeOpenCharge(charge) });

    expect(screen.getByTestId('billing-notice-address-required')).toBeInTheDocument();
  });

  it('adds the address notice with no charge at all', () => {
    renderNotices({ addressRequired: true });

    expect(screen.getByTestId('billing-notice-address-required')).toBeInTheDocument();
  });

  it('replaces "preparing the link" with the address notice when the address is the reason', () => {
    renderNotices({ addressRequired: true, openCharge: makeOpenCharge(NO_LINK) });

    expect(screen.queryByTestId('billing-notice-link-preparing')).not.toBeInTheDocument();
    expect(screen.getByTestId('billing-notice-address-required')).toBeInTheDocument();
  });

  it('keeps "preparing the link" when the address is complete (named)', () => {
    renderNotices({ addressRequired: false, openCharge: makeOpenCharge(NO_LINK) });

    expect(screen.getByTestId('billing-notice-link-preparing')).toBeInTheDocument();
    expect(screen.queryByTestId('billing-notice-address-required')).not.toBeInTheDocument();
  });

  it('never shows the address notice to an exempt account', () => {
    renderNotices({ exempt: true, addressRequired: true });

    expect(screen.queryByTestId('billing-notice-address-required')).not.toBeInTheDocument();
  });

  it('leads to the Dados tab from the notice', async () => {
    const summary = makeBillingSummary({ addressRequired: true });
    const onSelectTab = vi.fn();
    renderWithIntl(
      <BillingSummaryNotices
        summary={summary}
        view={buildBillingView(summary)}
        f={f}
        now={NOW}
        onSelectTab={onSelectTab}
      />,
    );

    await userEvent.click(screen.getByTestId('billing-address-required-action'));

    expect(onSelectTab).toHaveBeenCalledWith('details');
  });

  describe('a scheduled cancel (UC-133, UC-134 A7)', () => {
    const CANCEL_AT = '2026-11-24T02:59:59.999Z';
    const SCHEDULED = { cancelAt: CANCEL_AT, canCancel: false };

    it('says the undo is free until the date, and what happens after it, for an active subscription', () => {
      renderNotices(SCHEDULED);

      const notice = screen.getByTestId('billing-notice-canceling');
      expect(notice).toHaveTextContent('Cancelada — acesso até 23/11/2026');
      expect(notice).toHaveTextContent(
        'Nenhum valor será reembolsado e nenhuma nova cobrança será gerada',
      );
      expect(notice).toHaveTextContent(
        'Você pode reativar a assinatura até essa data, sem pagar nada',
      );
      expect(notice).toHaveTextContent('pelo menos 90 dias (180 se já houve pagamento)');
      expect(notice).toHaveTextContent('reativar passa a custar 1 mês');
    });

    it('draws the same scheduled notice for a paid trial, and none of the trial notices', () => {
      renderNotices({
        ...SCHEDULED,
        status: 'TRIALING',
        trialEndsAt: '2026-11-25T20:00:00.000Z',
        firstChargePaid: true,
      });

      expect(screen.getByTestId('billing-notice-canceling')).toHaveTextContent(
        'Cancelada — acesso até 23/11/2026',
      );
      expect(screen.queryByTestId('billing-notice-trial')).not.toBeInTheDocument();
      expect(screen.queryByTestId('billing-notice-first-charge')).not.toBeInTheDocument();
    });

    it('swaps the body once the date is reached and keeps the title and the date (named)', () => {
      renderNotices(SCHEDULED, undefined, NOW, undefined, true);

      const notice = screen.getByTestId('billing-notice-canceling');
      expect(notice).toHaveTextContent('Cancelada — acesso até 23/11/2026');
      expect(notice).toHaveTextContent('O acesso terminou e a conta será suspensa em instantes');
      expect(notice).toHaveTextContent('Depois disso você poderá reativar pagando 1 mês');
      expect(notice).not.toHaveTextContent('sem pagar nada');
    });

    it('is in English too', () => {
      renderNotices(SCHEDULED, { locale: 'en' });

      expect(screen.getByTestId('billing-notice-canceling')).toHaveTextContent(
        'You can reactivate the subscription until that date, at no cost',
      );
    });

    it('draws nothing for it on a past-due subscription, which keeps its own notice', () => {
      renderNotices({
        status: 'PAST_DUE',
        cancelAt: CANCEL_AT,
        suspendsAt: '2026-12-10T00:00:00.000Z',
      });

      expect(screen.queryByTestId('billing-notice-canceling')).not.toBeInTheDocument();
      expect(screen.getByTestId('billing-notice-past-due')).toBeInTheDocument();
    });
  });
});
