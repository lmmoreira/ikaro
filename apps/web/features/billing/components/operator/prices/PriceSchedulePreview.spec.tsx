// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import type { OperatorFormatters } from '../../../hooks/useOperatorFormatters';
import { PriceSchedulePreview } from './PriceSchedulePreview';

const formatters: OperatorFormatters = {
  money: (minor) => `R$ ${(minor / 100).toFixed(2).replace('.', ',')}`,
  day: (day) => day.split('-').reverse().join('/'),
  instant: (value) => value,
  monthYear: (value) => value,
  daysUntil: () => 0,
  today: () => '2026-12-11',
};

const PREVIEW = {
  affectedTenants: 9,
  currency: 'BRL',
  oldAmountMinor: 4900,
  newAmountMinor: 5400,
  minNoticeDays: 40,
  effectiveFrom: '2027-02-01',
};

function renderPreview(overrides: Partial<Parameters<typeof PriceSchedulePreview>[0]> = {}) {
  const props = {
    name: 'Hotsite',
    countryCode: 'BR',
    preview: PREVIEW,
    formatters,
    onApply: vi.fn(),
    onBack: vi.fn(),
    pending: false,
    feedback: null,
    ...overrides,
  };
  renderWithIntl(<PriceSchedulePreview {...props} />);
  return props;
}

describe('PriceSchedulePreview', () => {
  it('states that nothing was saved and shows the change with its date', () => {
    renderPreview();

    expect(screen.getByText('Nada foi salvo nem enviado ainda.')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-change')).toHaveTextContent(
      'Hotsite · BR: R$ 49,00 → R$ 54,00/mês · 01/02/2027',
    );
  });

  it('says how many accounts will be notified, in the singular too', () => {
    renderPreview();
    expect(screen.getByTestId('schedule-tenants')).toHaveTextContent('9 contas serão avisadas');
  });

  it('writes the singular for one account', () => {
    renderPreview({ preview: { ...PREVIEW, affectedTenants: 1 } });

    expect(screen.getByTestId('schedule-tenants')).toHaveTextContent('1 conta será avisada');
  });

  it('confirms and goes back through the pane', async () => {
    const user = userEvent.setup();
    const { onApply, onBack } = renderPreview();

    await user.click(screen.getByTestId('schedule-apply'));
    await user.click(screen.getByTestId('schedule-back'));

    expect(onApply).toHaveBeenCalledOnce();
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('locks both buttons while the schedule is being applied', () => {
    renderPreview({ pending: true });

    expect(screen.getByTestId('schedule-apply')).toBeDisabled();
    expect(screen.getByTestId('schedule-back')).toBeDisabled();
  });
});
