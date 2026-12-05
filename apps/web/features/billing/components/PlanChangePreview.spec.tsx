// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BillingErrorCode } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { renderWithIntl } from '@/test-utils';
import { createBillingFormatters } from '../model/billing-format';
import { selectionIssues, type PlanSelection } from '../model/plan-selection';
import { makeBillingPlan, makePlanPreview } from '../test/billing-test-data';
import { PlanChangePreview } from './PlanChangePreview';

const f = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});
const FEATURES = makeBillingPlan().features;
const FULL: PlanSelection = {
  HOTSITE: 'STANDARD',
  BOOKING: 'STANDARD',
  LOYALTY: 'STANDARD',
  CHATBOT: 'BASIC',
  LEAD_FORM: 'STANDARD',
};

function renderPreview(props: Partial<React.ComponentProps<typeof PlanChangePreview>> = {}) {
  const onRetry = vi.fn();
  const view = renderWithIntl(
    <PlanChangePreview
      features={FEATURES}
      issues={selectionIssues(FULL, FEATURES)}
      dirty={false}
      quote={null}
      isLoading={false}
      error={null}
      onRetry={onRetry}
      savedTotalMinor={24500}
      trial={false}
      f={f}
      {...props}
    />,
  );
  return { onRetry, ...view };
}

const DIRTY = { dirty: true };

describe('PlanChangePreview', () => {
  it('says nothing changes and shows the saved total for an untouched selection', () => {
    renderPreview();

    expect(screen.getByTestId('billing-plan-changes')).toHaveTextContent(
      'Nenhuma alteração. O plano atual segue como está.',
    );
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('R$ 245,00');
  });

  it('lists each change with when it starts and what it adds to the total, and the previous total', () => {
    renderPreview({
      ...DIRTY,
      quote: makePlanPreview({
        newTotalMinor: 26600,
        changes: [
          {
            featureKey: 'CHATBOT',
            kind: 'TIER_CHANGE',
            fromTier: 'BASIC',
            toTier: 'PLUS',
            effectiveFrom: '2026-11-10',
          },
          {
            featureKey: 'LEAD_FORM',
            kind: 'REMOVE',
            fromTier: 'STANDARD',
            toTier: null,
            effectiveFrom: '2026-11-10',
          },
        ],
      }),
    });

    const [chatbot, form] = screen.getAllByTestId('billing-plan-change');
    expect(chatbot).toHaveTextContent('Chatbot');
    expect(chatbot).toHaveTextContent('Muda de Básico para Plus em 10/11/2026');
    expect(chatbot).toHaveTextContent('+ R$ 40,00');
    expect(form).toHaveTextContent('Sai em 10/11/2026');
    expect(form).toHaveTextContent('− R$ 19,00');
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('R$ 266,00');
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('antes R$ 245,00');
  });

  it('says a feature added now starts in the next paid period, never at once', () => {
    renderPreview({
      ...DIRTY,
      quote: makePlanPreview({
        changes: [
          {
            featureKey: 'LEAD_FORM',
            kind: 'ADD',
            fromTier: null,
            toTier: 'STANDARD',
            effectiveFrom: '2026-11-10',
          },
        ],
      }),
    });

    expect(screen.getByTestId('billing-plan-change')).toHaveTextContent(
      'Entra no próximo período pago — 10/11/2026',
    );
  });

  it('says "with the payment" for a payment suspension, where no date applies (A14)', () => {
    renderPreview({
      ...DIRTY,
      quote: makePlanPreview({
        newTotalMinor: 19900,
        effectiveFrom: null,
        changes: [
          {
            featureKey: 'LEAD_FORM',
            kind: 'ADD',
            fromTier: null,
            toTier: 'STANDARD',
            effectiveFrom: null,
          },
          {
            featureKey: 'LOYALTY',
            kind: 'REMOVE',
            fromTier: 'STANDARD',
            toTier: null,
            effectiveFrom: null,
          },
        ],
      }),
    });

    const [add, remove] = screen.getAllByTestId('billing-plan-change');
    expect(add).toHaveTextContent('Entra com o pagamento da reativação');
    expect(remove).toHaveTextContent('Fica fora do plano reativado');
  });

  it('describes a trial change by what the first charge includes', () => {
    renderPreview({
      ...DIRTY,
      trial: true,
      quote: makePlanPreview({
        changes: [
          {
            featureKey: 'LOYALTY',
            kind: 'REMOVE',
            fromTier: 'STANDARD',
            toTier: null,
            effectiveFrom: '2026-11-04',
          },
          {
            featureKey: 'LEAD_FORM',
            kind: 'ADD',
            fromTier: null,
            toTier: 'STANDARD',
            effectiveFrom: '2026-11-04',
          },
        ],
      }),
    });

    const [remove, add] = screen.getAllByTestId('billing-plan-change');
    expect(remove).toHaveTextContent('Não incluir na primeira cobrança');
    expect(add).toHaveTextContent('Incluído na primeira cobrança de 04/11/2026');
  });

  it('says the changes move to the following period when the next invoice is already paid (A7)', () => {
    renderPreview({ ...DIRTY, quote: makePlanPreview({ deferredBecauseNextInvoicePaid: true }) });

    expect(screen.getByTestId('billing-plan-deferred')).toHaveTextContent(
      'A próxima fatura já foi paga',
    );
  });

  it('shows a pending state and no total while the quote of the current selection is on its way', () => {
    renderPreview({ ...DIRTY, isLoading: true });

    expect(screen.getByTestId('billing-plan-loading')).toHaveTextContent('Calculando o novo total');
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('—');
    expect(screen.getByTestId('billing-plan-total')).not.toHaveTextContent('R$');
  });

  it('shows a retry when the quote could not be asked for, with the total unknown', async () => {
    const { onRetry } = renderPreview({ ...DIRTY, error: new ApiError(503, 'down') });

    expect(screen.getByTestId('billing-plan-preview-error')).toHaveTextContent(
      'Não foi possível calcular o novo total',
    );
    expect(screen.getByTestId('billing-plan-preview-error')).toHaveTextContent(
      'Sua seleção foi mantida. Tente novamente em instantes.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('says why the server refused the quote and offers no retry for it', () => {
    renderPreview({
      ...DIRTY,
      error: new ApiError(422, 'x', { code: BillingErrorCode.NO_PRICE_FOR_COUNTRY }),
    });

    const message = screen.getByTestId('billing-plan-preview-error');
    expect(message).toHaveTextContent(
      'Uma das opções selecionadas não está disponível para o seu país no momento.',
    );
    expect(message).not.toHaveTextContent('Tente novamente em instantes');
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
  });

  it('explains an empty selection', () => {
    renderPreview({ ...DIRTY, issues: selectionIssues({}, FEATURES) });

    expect(screen.getByTestId('billing-plan-changes-empty')).toHaveTextContent(
      'O plano precisa manter pelo menos um recurso.',
    );
  });

  it('names a feature whose requirement was switched off', () => {
    const withoutBooking: PlanSelection = { ...FULL };
    delete (withoutBooking as Record<string, unknown>).BOOKING;
    renderPreview({ ...DIRTY, issues: selectionIssues(withoutBooking, FEATURES) });

    expect(screen.getByTestId('billing-plan-unmet')).toHaveTextContent(
      'Fidelidade precisa de Agendamento. Adicione Agendamento ou remova Fidelidade.',
    );
  });

  it('shows no total when the plan has none priced and nothing is edited', () => {
    renderPreview({ savedTotalMinor: null });

    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('—');
  });
});
