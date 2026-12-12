// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { makeOperatorPrice } from '../../../test/operator-test-data';
import type { OperatorFormatters } from '../../../hooks/useOperatorFormatters';
import { PriceAdjustForm, excludeKey, type AdjustValues } from './PriceAdjustForm';

const formatters: OperatorFormatters = {
  money: (minor) => `R$ ${(minor / 100).toFixed(2).replace('.', ',')}`,
  day: (day) => day.split('-').reverse().join('/'),
  instant: (value) => value,
  monthYear: (value) => value,
  daysUntil: () => 0,
  today: () => '2026-12-11',
};

const VALUES: AdjustValues = {
  percent: '',
  roundToMinor: 1,
  effectiveFrom: '',
  reason: '',
  excluded: [],
};

function renderForm(overrides: Partial<Parameters<typeof PriceAdjustForm>[0]> = {}) {
  const props = {
    countryCode: 'BR',
    prices: [makeOperatorPrice(), makeOperatorPrice({ featureKey: 'CHATBOT', tier: 'PLUS' })],
    values: VALUES,
    onChange: vi.fn(),
    onSubmit: vi.fn(),
    invalid: [],
    pending: false,
    feedback: null,
    formatters,
    ...overrides,
  };
  renderWithIntl(<PriceAdjustForm {...props} />);
  return props;
}

describe('PriceAdjustForm', () => {
  it('keys an excluded price by its feature and plan', () => {
    expect(excludeKey({ featureKey: 'CHATBOT', tier: 'PLUS' })).toBe('CHATBOT:PLUS');
  });

  it('offers the exact-to-the-cent rounding by default, then dimes and whole reais', () => {
    renderForm();

    const select = screen.getByTestId('adjust-round') as HTMLSelectElement;
    expect(select.value).toBe('1');
    expect([...select.options].map((option) => option.text)).toEqual([
      'R$ 0,01 (exato, padrão)',
      'R$ 0,10',
      'R$ 1,00 (reais inteiros)',
    ]);
  });

  it('hints the 40-day minimum for an increase and tomorrow for a decrease', async () => {
    const increase = renderForm({ values: { ...VALUES, percent: '10' } });
    fireEvent.click(screen.getByTestId('adjust-effective'));
    const grid = within(screen.getByRole('grid'));
    expect(grid.getByRole('button', { name: /(^|\D)19(\D|$)/ })).toBeDisabled();
    expect(grid.getByRole('button', { name: /(^|\D)20(\D|$)/ })).toBeEnabled();
    expect(screen.getByText(/a partir de 20\/01\/2027/)).toBeInTheDocument();
    expect(increase.onChange).not.toHaveBeenCalled();
  });

  it('lowers the minimum to tomorrow when the percentage is negative', () => {
    renderForm({ values: { ...VALUES, percent: '-5' } });

    fireEvent.click(screen.getByTestId('adjust-effective'));
    const grid = within(screen.getByRole('grid'));
    expect(grid.getByRole('button', { name: /(^|\D)11(\D|$)/ })).toBeDisabled();
    expect(grid.getByRole('button', { name: /(^|\D)12(\D|$)/ })).toBeEnabled();
  });

  it('reports each edit with the other values intact', async () => {
    const user = userEvent.setup();
    const { onChange } = renderForm();

    await user.type(screen.getByTestId('adjust-percent'), '1');

    expect(onChange).toHaveBeenCalledWith({ ...VALUES, percent: '1' });
  });

  it('excludes and re-includes a price', async () => {
    const user = userEvent.setup();
    const { onChange } = renderForm();

    await user.click(
      screen
        .getAllByTestId('adjust-exclude')
        .find((el) => el.getAttribute('data-price') === 'CHATBOT:PLUS')!,
    );

    expect(onChange).toHaveBeenCalledWith({ ...VALUES, excluded: ['CHATBOT:PLUS'] });
  });

  it('outlines every invalid field at once, with its own message', () => {
    renderForm({ invalid: ['percent', 'effectiveFrom', 'reason'] });

    expect(screen.getByTestId('adjust-percent')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('adjust-effective')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('adjust-reason')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('adjust-percent')).toHaveAccessibleDescription(/\S/);
    expect(screen.getByTestId('adjust-effective')).toHaveAccessibleDescription(/\S/);
    expect(screen.getByTestId('adjust-reason')).toHaveAccessibleDescription(/\S/);
    expect(screen.getByText('Informe a porcentagem.')).toBeInTheDocument();
    expect(screen.getByText('Informe a data.')).toBeInTheDocument();
    expect(screen.getByText('Informe o motivo.')).toBeInTheDocument();
  });

  it('submits through the pane and locks the month cycle', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();

    expect(screen.getByText(/Mensal/)).toBeInTheDocument();
    expect(screen.getByText(/Anual: em breve/)).toBeInTheDocument();
    await user.click(screen.getByTestId('adjust-preview'));

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('NEGATIVE: shows no exclusion list when the country has no prices', () => {
    renderForm({ prices: [] });

    expect(screen.queryByText('Não reajustar (opcional)')).not.toBeInTheDocument();
  });
});
