// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { BillingOperatorAdjustPreviewResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import type { OperatorFormatters } from '../../../hooks/useOperatorFormatters';
import { PriceAdjustPreview } from './PriceAdjustPreview';

const formatters: OperatorFormatters = {
  money: (minor) => `R$ ${(minor / 100).toFixed(2).replace('.', ',')}`,
  day: (day) => day.split('-').reverse().join('/'),
  instant: (value) => value,
  monthYear: (value) => value,
  daysUntil: () => 0,
  today: () => '2026-12-11',
};

const PREVIEW: BillingOperatorAdjustPreviewResponse = {
  batchPreview: [
    {
      featureKey: 'HOTSITE',
      tier: 'STANDARD',
      cycle: 'MONTHLY',
      oldAmountMinor: 4900,
      newAmountMinor: 5390,
    },
    {
      featureKey: 'CHATBOT',
      tier: 'PLUS',
      cycle: 'MONTHLY',
      oldAmountMinor: 7900,
      newAmountMinor: 8690,
    },
  ],
  unchanged: [{ featureKey: 'LOYALTY', tier: 'STANDARD', cycle: 'MONTHLY', amountMinor: 2900 }],
  affectedTenants: 14,
  sampleTenantTotals: [{ tenantId: 't-1', oldTotalMinor: 18700, newTotalMinor: 20570 }],
  minNoticeDays: 40,
  effectiveFrom: '2027-02-01',
  previewHash: 'hash-1',
};

function renderPreview(overrides: Partial<Parameters<typeof PriceAdjustPreview>[0]> = {}) {
  const props = {
    preview: PREVIEW,
    countryCode: 'BR',
    percent: 10,
    roundToMinor: 1,
    formatters,
    onApply: vi.fn(),
    onBack: vi.fn(),
    pending: false,
    feedback: null,
    ...overrides,
  };
  renderWithIntl(<PriceAdjustPreview {...props} />);
  return props;
}

describe('PriceAdjustPreview', () => {
  it('states that nothing was saved, with the country, percentage, rounding and date', () => {
    renderPreview();

    expect(screen.getByTestId('adjust-summary')).toHaveTextContent(
      'Nada foi salvo nem enviado ainda. BR · +10% · arredondado a R$ 0,01 · vale a partir de 01/02/2027.',
    );
  });

  it('shows each price old → new, and the ones that stay', () => {
    renderPreview();

    expect(screen.getByTestId('adjust-changes')).toHaveTextContent('R$ 49,00 → R$ 53,90');
    expect(screen.getByTestId('adjust-changes')).toHaveTextContent('R$ 79,00 → R$ 86,90');
    expect(screen.getByTestId('adjust-unchanged')).toHaveTextContent('Não mudam: Fidelidade.');
  });

  it('says how many accounts are told and shows the sample totals without a name', () => {
    renderPreview();

    expect(screen.getByTestId('adjust-tenants')).toHaveTextContent('14 contas recebem um e-mail');
    expect(screen.getByTestId('adjust-samples')).toHaveTextContent(
      'Conta de exemplo 1: R$ 187,00 → R$ 205,70/mês',
    );
    expect(screen.queryByText('t-1')).not.toBeInTheDocument();
  });

  it('writes the singular for one account and a minus for a decrease', () => {
    renderPreview({ preview: { ...PREVIEW, affectedTenants: 1 }, percent: -5 });

    expect(screen.getByTestId('adjust-tenants')).toHaveTextContent('1 conta recebe um e-mail');
    expect(screen.getByTestId('adjust-summary')).toHaveTextContent('-5%');
  });

  it('applies and goes back through the pane', async () => {
    const user = userEvent.setup();
    const { onApply, onBack } = renderPreview();

    await user.click(screen.getByTestId('adjust-apply'));
    await user.click(screen.getByTestId('adjust-back'));

    expect(onApply).toHaveBeenCalledOnce();
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('locks both buttons while applying', () => {
    renderPreview({ pending: true });

    expect(screen.getByTestId('adjust-apply')).toBeDisabled();
    expect(screen.getByTestId('adjust-back')).toBeDisabled();
    expect(screen.getByTestId('adjust-apply')).toHaveTextContent('Aplicando…');
  });

  it('omits the unchanged line and the samples when there are none', () => {
    renderPreview({ preview: { ...PREVIEW, unchanged: [], sampleTenantTotals: [] } });

    expect(screen.queryByTestId('adjust-unchanged')).not.toBeInTheDocument();
    expect(screen.queryByTestId('adjust-samples')).not.toBeInTheDocument();
  });
});
