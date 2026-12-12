// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { makeOperatorPrice } from '../../../test/operator-test-data';
import type { OperatorFormatters } from '../../../hooks/useOperatorFormatters';
import { PriceRow, priceBasePath } from './PriceRow';

const formatters: OperatorFormatters = {
  money: (minor) => `R$ ${(minor / 100).toFixed(2).replace('.', ',')}`,
  day: (day) => day.split('-').reverse().join('/'),
  instant: (value) => value,
  monthYear: (value) => value,
  daysUntil: () => 0,
  today: () => '2026-12-11',
};

const renderRow = (price = makeOperatorPrice()) =>
  renderWithIntl(
    <ul>
      <PriceRow price={price} countryCode="BR" formatters={formatters} />
    </ul>,
  );

describe('PriceRow', () => {
  it('builds the path of one price from its feature, country and plan', () => {
    expect(priceBasePath(makeOperatorPrice({ featureKey: 'CHATBOT', tier: 'BASIC' }), 'US')).toBe(
      '/dashboard/platform/prices/CHATBOT/US/BASIC',
    );
  });

  it('shows the amount, the plan line and both actions for an offered price', () => {
    renderRow();

    expect(screen.getByTestId('price-amount')).toHaveTextContent('R$ 49,00');
    expect(screen.getByText('Plano Padrão · HOTSITE · mensal')).toBeInTheDocument();
    expect(screen.getByTestId('price-offered')).toHaveTextContent('Oferecido');
    expect(screen.getByTestId('price-action-schedule')).toHaveTextContent('Agendar preço');
    expect(screen.getByTestId('price-action-unselect')).toHaveTextContent('Parar de oferecer');
  });

  it('says there is no price in force when every version starts later', () => {
    renderRow(
      makeOperatorPrice({
        amountMinor: null,
        upcoming: { amountMinor: 5400, effectiveFrom: '2027-02-01', announcedAt: null },
      }),
    );

    expect(screen.getByTestId('price-amount')).toHaveTextContent('Sem preço em vigor');
    expect(screen.getByTestId('price-upcoming')).toHaveTextContent('R$ 54,00');
  });

  it('NEGATIVE: offers no "stop offering" for a price already not offered', () => {
    renderRow(makeOperatorPrice({ selectable: false }));

    expect(screen.getByTestId('price-offered')).toHaveTextContent('Não oferecido a novos');
    expect(screen.queryByTestId('price-action-unselect')).not.toBeInTheDocument();
    expect(screen.getByTestId('price-action-schedule')).toBeInTheDocument();
  });
});
