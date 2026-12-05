// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { BillingPlanFeatureDto } from '@ikaro/types';
import { axe } from 'jest-axe';
import { renderWithIntl } from '@/test-utils';
import { createBillingFormatters } from '../model/billing-format';
import { makeBillingPlan } from '../test/billing-test-data';
import { PlanFeatureRow } from './PlanFeatureRow';

const f = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});
const FEATURES = makeBillingPlan().features;
const feature = (key: string): BillingPlanFeatureDto =>
  FEATURES.find((entry) => entry.featureKey === key)!;

function renderRow(props: Partial<React.ComponentProps<typeof PlanFeatureRow>> = {}) {
  const onToggle = vi.fn();
  const onTierChange = vi.fn();
  const view = renderWithIntl(
    <PlanFeatureRow
      feature={feature('BOOKING')}
      tier="STANDARD"
      locked={false}
      unmet={[]}
      inUse={null}
      scheduled={null}
      f={f}
      onToggle={onToggle}
      onTierChange={onTierChange}
      {...props}
    />,
  );
  return { onToggle, onTierChange, ...view };
}

describe('PlanFeatureRow', () => {
  it('shows the feature, what it needs and its price from the catalog', () => {
    renderRow();

    expect(screen.getByRole('switch', { name: /Agendamento/ })).toBeChecked();
    expect(screen.getByText(/Reservas online, agenda/)).toBeInTheDocument();
    expect(screen.getByTestId('billing-plan-requires')).toHaveTextContent('Precisa de Hotsite');
    expect(screen.getByTestId('billing-plan-price')).toHaveTextContent('R$ 109,00 por mês');
  });

  it('reports the toggle', async () => {
    const { onToggle } = renderRow();

    await userEvent.click(screen.getByRole('switch'));

    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('shows "a partir de" for a feature sold in more than one tier, and the tier choice only while on', () => {
    const { rerender } = renderRow({ feature: feature('CHATBOT'), tier: 'BASIC' });

    expect(screen.getByTestId('billing-plan-price')).toHaveTextContent(
      'A partir de R$ 39,00 por mês',
    );
    expect(screen.getAllByTestId('billing-plan-tier')).toHaveLength(2);

    rerender(
      <PlanFeatureRow
        feature={feature('CHATBOT')}
        tier={undefined}
        locked={false}
        unmet={[]}
        inUse={null}
        scheduled={null}
        f={f}
        onToggle={vi.fn()}
        onTierChange={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('billing-plan-tier')).toBeNull();
  });

  it('passes the chosen chatbot tier up', async () => {
    const { onTierChange } = renderRow({ feature: feature('CHATBOT'), tier: 'BASIC' });

    await userEvent.click(screen.getByRole('radio', { name: /Plus/ }));

    expect(onTierChange).toHaveBeenCalledWith('PLUS');
  });

  it('highlights a requirement that is off while the feature is on', () => {
    renderRow({ unmet: ['HOTSITE'] });

    expect(screen.getByTestId('billing-plan-requires')).toHaveClass('text-amber-800');
  });

  it('shows the dated list-price change on a feature that has one (01k)', () => {
    const chatbot = feature('CHATBOT');
    renderRow({
      feature: {
        ...chatbot,
        tiers: chatbot.tiers.map((tier) =>
          tier.tier === 'BASIC'
            ? { ...tier, upcoming: { amountMinor: 4900, effectiveFrom: '2026-12-10' } }
            : tier,
        ),
      },
      tier: 'BASIC',
    });

    expect(screen.getByTestId('billing-plan-upcoming')).toHaveTextContent(
      'Novo valor a partir de 10/12/2026: R$ 49,00 por mês',
    );
  });

  it("never shows another tier's announced price under the selected tier", () => {
    const chatbot = feature('CHATBOT');
    renderRow({
      feature: {
        ...chatbot,
        tiers: chatbot.tiers.map((tier) =>
          tier.tier === 'PLUS'
            ? { ...tier, upcoming: { amountMinor: 8900, effectiveFrom: '2026-12-10' } }
            : tier,
        ),
      },
      tier: 'BASIC',
    });

    expect(screen.queryByTestId('billing-plan-upcoming')).toBeNull();
  });

  it('shows the announced price of the cheapest tier on a feature that is off', () => {
    const chatbot = feature('CHATBOT');
    renderRow({
      feature: {
        ...chatbot,
        tiers: chatbot.tiers.map((tier) =>
          tier.tier === 'BASIC'
            ? { ...tier, upcoming: { amountMinor: 4900, effectiveFrom: '2026-12-10' } }
            : tier,
        ),
      },
      tier: undefined,
    });

    expect(screen.getByTestId('billing-plan-upcoming')).toHaveTextContent(
      'Novo valor a partir de 10/12/2026: R$ 49,00 por mês',
    );
  });

  it('renders a feature with no price on sale as unavailable and cannot be switched on (A6)', async () => {
    const { onToggle } = renderRow({
      feature: {
        ...feature('LEAD_FORM'),
        tiers: [{ tier: 'STANDARD', unitPriceMinor: null, available: false }],
      },
      tier: undefined,
    });

    expect(screen.getByTestId('billing-plan-price')).toHaveTextContent('Indisponível no seu país');
    expect(screen.getByRole('switch')).toBeDisabled();
    await userEvent.click(screen.getByRole('switch'));
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('keeps showing its value but cannot be changed while locked', async () => {
    const { onToggle } = renderRow({ locked: true, feature: feature('CHATBOT'), tier: 'BASIC' });

    expect(screen.getByRole('switch')).toBeChecked();
    expect(screen.getByRole('switch')).toBeDisabled();
    expect(screen.getByRole('radio', { name: /Plus/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('switch'));
    expect(onToggle).not.toHaveBeenCalled();
  });

  it.each([
    [
      'START',
      { kind: 'START' as const, tier: 'STANDARD' as const, date: '2026-11-10' },
      'Começa em 10/11/2026',
    ],
    ['END', { kind: 'END' as const, date: '2026-11-10' }, 'Sai em 10/11/2026'],
    [
      'TIER',
      {
        kind: 'TIER' as const,
        from: 'BASIC' as const,
        tier: 'PLUS' as const,
        date: '2026-11-10',
      },
      'Hoje: Básico. Passa para Plus em 10/11/2026',
    ],
  ])('says what is already scheduled for the feature (%s)', (_name, scheduled, text) => {
    renderRow({ scheduled });

    expect(screen.getByTestId('billing-plan-scheduled-note')).toHaveTextContent(text);
  });

  it('names what blocks the removal beside the switch it is about (08i)', () => {
    renderRow({ inUse: { message: 'Há 3 agendamento(s).', blockers: [] } });

    expect(screen.getByTestId('billing-plan-in-use')).toHaveTextContent('Há 3 agendamento(s).');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderRow({ feature: feature('CHATBOT'), tier: 'BASIC' });

    expect(await axe(container)).toHaveNoViolations();
  });
});
