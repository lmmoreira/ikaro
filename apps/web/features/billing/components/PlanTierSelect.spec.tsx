// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { createBillingFormatters } from '../model/billing-format';
import { makeBillingPlan } from '../test/billing-test-data';
import { PlanTierSelect } from './PlanTierSelect';

const f = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});
const CHATBOT = makeBillingPlan().features.find((feature) => feature.featureKey === 'CHATBOT')!;

function renderSelect(overrides: Partial<React.ComponentProps<typeof PlanTierSelect>> = {}) {
  const onChange = vi.fn();
  const view = renderWithIntl(
    <PlanTierSelect
      tiers={CHATBOT.tiers}
      value="BASIC"
      disabled={false}
      f={f}
      onChange={onChange}
      {...overrides}
    />,
  );
  return { onChange, ...view };
}

describe('PlanTierSelect', () => {
  it('offers Básico and Plus with their own prices, the held one chosen', () => {
    renderSelect();

    expect(screen.getByRole('radio', { name: /Básico/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Plus/ })).not.toBeChecked();
    expect(screen.getByText('R$ 39,00 por mês')).toBeInTheDocument();
    expect(screen.getByText('R$ 79,00 por mês — mais conversas por dia')).toBeInTheDocument();
  });

  it('reports the tier the manager picks', async () => {
    const { onChange } = renderSelect();

    await userEvent.click(screen.getByRole('radio', { name: /Plus/ }));

    expect(onChange).toHaveBeenCalledWith('PLUS');
  });

  it('cannot be changed while locked', async () => {
    const { onChange } = renderSelect({ disabled: true });

    await userEvent.click(screen.getByRole('radio', { name: /Plus/ }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /Plus/ })).toBeDisabled();
  });

  it('shows a tier with no price on sale as unavailable and cannot choose it (A6)', async () => {
    const { onChange } = renderSelect({
      tiers: CHATBOT.tiers.map((tier) =>
        tier.tier === 'PLUS' ? { ...tier, unitPriceMinor: null, available: false } : tier,
      ),
    });

    expect(screen.getByRole('radio', { name: /Plus/ })).toBeDisabled();
    expect(screen.getByText('Indisponível no seu país')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /Plus/ }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('is a named group with no accessibility violations', async () => {
    const { container } = renderSelect();

    expect(screen.getByRole('group', { name: 'Nível do chatbot' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
