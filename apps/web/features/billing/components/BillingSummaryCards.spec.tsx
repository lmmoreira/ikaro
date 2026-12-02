// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { createBillingFormatters } from '../model/billing-format';
import { buildBillingView } from '../model/billing-view-model';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import { OpenChargeCard, PlanCard, SituationCard } from './BillingSummaryCards';

const f = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});

type SummaryOverrides = Parameters<typeof makeBillingSummary>[0];

function props(overrides: SummaryOverrides = {}) {
  const summary = makeBillingSummary(overrides);
  return { summary, view: buildBillingView(summary), f };
}

describe('SituationCard', () => {
  it.each([
    ['active: the next due day', {}, 'Próximo vencimento', '10/11/2026'],
    [
      'trial: the end of the trial, in the subscription zone',
      { status: 'TRIALING' as const, trialEndsAt: '2026-12-01T03:00:00.000Z' },
      'Fim do teste',
      '01/12/2026',
    ],
    [
      'past due: since when',
      { status: 'PAST_DUE' as const, pastDueSince: '2026-10-21T03:00:00.000Z' },
      'Em atraso desde',
      '21/10/2026',
    ],
    [
      'suspended: when',
      {
        status: 'SUSPENDED' as const,
        suspensionReason: 'NON_PAYMENT' as const,
        suspendedAt: '2026-11-02T03:00:00.000Z',
      },
      'Suspensa em',
      '02/11/2026',
    ],
    [
      'a canceled suspension: when it was canceled',
      {
        status: 'SUSPENDED' as const,
        suspensionReason: 'CANCELED' as const,
        suspendedAt: '2026-11-02T03:00:00.000Z',
      },
      'Cancelada em',
      '02/11/2026',
    ],
    [
      'a scheduled cancel: the last day of access',
      { cancelAt: '2026-11-10T02:59:59.999Z' },
      'Acesso até',
      '09/11/2026',
    ],
  ])('shows %s', (_name, overrides, label, value) => {
    renderWithIntl(<SituationCard {...props(overrides)} onSelectTab={vi.fn()} />);

    const row = screen.getByTestId('billing-row-date');
    expect(row).toHaveTextContent(label);
    expect(row).toHaveTextContent(value);
  });

  it('shows the monthly amount, or "preço indisponível" when no price is in force', () => {
    const { unmount } = renderWithIntl(<SituationCard {...props()} onSelectTab={vi.fn()} />);
    expect(screen.getByTestId('billing-row-total')).toHaveTextContent('R$ 245,00');
    unmount();

    renderWithIntl(<SituationCard {...props({ totalMinor: null })} onSelectTab={vi.fn()} />);
    expect(screen.getByTestId('billing-row-total')).toHaveTextContent('preço indisponível');
  });

  it('opens the automatic-billing tab from its status row', async () => {
    const onSelectTab = vi.fn();
    renderWithIntl(<SituationCard {...props()} onSelectTab={onSelectTab} />);

    await userEvent.click(
      within(screen.getByTestId('billing-row-auto')).getByRole('button', { name: 'Em breve' }),
    );

    expect(onSelectTab).toHaveBeenCalledWith('automatica');
  });
});

describe('OpenChargeCard', () => {
  it('shows nothing when no charge is open and no reactivation is quoted', () => {
    const { container } = renderWithIntl(<OpenChargeCard {...props()} />);

    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ['an open period charge', makeOpenCharge(), 'Cobrança em aberto'],
    ['an overdue charge', makeOpenCharge({ status: 'OVERDUE' }), 'Cobrança em atraso'],
    ['a recovery charge', makeOpenCharge({ kind: 'RECOVERY' }), 'Pague 1 mês para reativar'],
  ])('titles %s', (_name, openCharge, title) => {
    renderWithIntl(<OpenChargeCard {...props({ openCharge })} />);

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByTestId('billing-open-charge')).toHaveTextContent('R$ 245,00');
    expect(screen.getByTestId('billing-open-charge')).toHaveTextContent('10/11/2026');
  });

  it('explains a recovery charge, and not a period one', () => {
    const { unmount } = renderWithIntl(
      <OpenChargeCard {...props({ openCharge: makeOpenCharge({ kind: 'RECOVERY' }) })} />,
    );
    expect(screen.getByText(/cobrado para reativar a conta/)).toBeInTheDocument();
    unmount();

    renderWithIntl(<OpenChargeCard {...props({ openCharge: makeOpenCharge() })} />);
    expect(screen.queryByText(/cobrado para reativar a conta/)).not.toBeInTheDocument();
  });

  it('quotes one month of the saved plan for a canceled suspension with no charge yet', () => {
    renderWithIntl(
      <OpenChargeCard
        {...props({ status: 'SUSPENDED', suspensionReason: 'CANCELED', canCancel: false })}
      />,
    );

    expect(screen.getByTestId('billing-reactivation-quote')).toHaveTextContent(
      'Um mês: R$ 245,00 (cobrado ao reativar)',
    );
  });
});

describe('PlanCard', () => {
  it('lists the features with their tier and price and the total', () => {
    renderWithIntl(<PlanCard summary={props().summary} f={f} />);

    expect(screen.getAllByTestId('billing-plan-item')).toHaveLength(5);
    expect(screen.getByText('Chatbot · Básico')).toBeInTheDocument();
    expect(screen.getByText('R$ 109,00')).toBeInTheDocument();
    expect(screen.getByTestId('billing-plan-total')).toHaveTextContent('R$ 245,00');
  });

  it('shows nothing for an exempt account, which has no plan items', () => {
    const { container } = renderWithIntl(
      <PlanCard summary={props({ exempt: true, items: [], totalMinor: 0 }).summary} f={f} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('shows "preço indisponível" for an item with no price in force', () => {
    renderWithIntl(
      <PlanCard
        summary={
          props({ items: [{ featureKey: 'HOTSITE', tier: 'STANDARD', unitPriceMinor: null }] })
            .summary
        }
        f={f}
      />,
    );

    expect(screen.getByTestId('billing-plan-item')).toHaveTextContent('preço indisponível');
  });
});
