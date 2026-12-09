// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PublicPricesOfferedResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { TrialPriceTable } from './TrialPriceTable';

const prices: PublicPricesOfferedResponse = {
  countryCode: 'BR',
  currency: 'BRL',
  taxBehavior: 'INCLUSIVE',
  items: [
    { featureKey: 'HOTSITE', tier: 'STANDARD', amountMinor: 4900 },
    { featureKey: 'BOOKING', tier: 'STANDARD', amountMinor: 10900 },
    { featureKey: 'CHATBOT', tier: 'BASIC', amountMinor: 3900 },
    { featureKey: 'CHATBOT', tier: 'PLUS', amountMinor: 7900 },
  ],
};

function row(feature: string): HTMLElement {
  const found = screen
    .getAllByTestId('trial-price-row')
    .find((element) => element.getAttribute('data-feature') === feature);
  if (!found) throw new Error(`no row for ${feature}`);
  return found;
}

describe('TrialPriceTable', () => {
  it('shows a busy skeleton while loading (02c)', () => {
    renderWithIntl(<TrialPriceTable state={{ status: 'loading' }} />);

    expect(screen.getByTestId('trial-prices-loading')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByTestId('trial-prices')).not.toBeInTheDocument();
  });

  it('lists each feature once with its name, its description and its monthly price (02)', () => {
    renderWithIntl(<TrialPriceTable state={{ status: 'ok', prices }} />);

    expect(screen.getAllByTestId('trial-price-row')).toHaveLength(3);
    expect(within(row('HOTSITE')).getByText('Hotsite')).toBeInTheDocument();
    expect(within(row('HOTSITE')).getByText('Página pública do seu negócio')).toBeInTheDocument();
    expect(within(row('HOTSITE')).getByTestId('trial-price')).toHaveTextContent(
      /R\$\s*49,00 por mês/,
    );
  });

  it('writes money in the currency of the response', () => {
    renderWithIntl(
      <TrialPriceTable
        state={{
          status: 'ok',
          prices: { ...prices, currency: 'USD', items: [prices.items[0]!] },
        }}
      />,
      { locale: 'en' },
    );

    expect(screen.getByTestId('trial-price')).toHaveTextContent('$49.00');
  });

  it('shows a feature with several tiers as "a partir de" with each tier under it', () => {
    renderWithIntl(<TrialPriceTable state={{ status: 'ok', prices }} />);

    const chatbot = row('CHATBOT');
    expect(within(chatbot).getByTestId('trial-price')).toHaveTextContent(
      /A partir de R\$\s*39,00 por mês/,
    );
    expect(chatbot).toHaveTextContent(/Básico: R\$\s*39,00/);
    expect(chatbot).toHaveTextContent(/Plus: R\$\s*79,00/);
  });

  it('shows an announced price only when there is one', () => {
    const withUpcoming: PublicPricesOfferedResponse = {
      ...prices,
      items: [
        {
          featureKey: 'HOTSITE',
          tier: 'STANDARD',
          amountMinor: 4900,
          upcoming: { amountMinor: 5900, effectiveFrom: '2027-02-01' },
        },
        { featureKey: 'BOOKING', tier: 'STANDARD', amountMinor: 10900 },
      ],
    };
    renderWithIntl(<TrialPriceTable state={{ status: 'ok', prices: withUpcoming }} />);

    const upcoming = screen.getAllByTestId('trial-upcoming');
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]).toHaveTextContent(/R\$\s*59,00/);
    expect(upcoming[0]).toHaveTextContent('01/02/2027');
    expect(within(row('BOOKING')).queryByTestId('trial-upcoming')).not.toBeInTheDocument();
  });

  it('is Brazil and monthly only: no country switch and no annual toggle', () => {
    renderWithIntl(<TrialPriceTable state={{ status: 'ok', prices }} />);

    expect(screen.queryByText(/anual/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/United States/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('says whether the prices include tax', () => {
    const { rerender } = renderWithIntl(<TrialPriceTable state={{ status: 'ok', prices }} />);
    expect(screen.getByText('Preços mensais, impostos incluídos.')).toBeInTheDocument();

    rerender(
      <TrialPriceTable state={{ status: 'ok', prices: { ...prices, taxBehavior: 'EXCLUSIVE' } }} />,
    );
    expect(screen.getByText('Preços mensais, mais impostos.')).toBeInTheDocument();
  });

  it('shows the error notice with a retry that signup does not depend on (02d)', () => {
    const retry = vi.fn();
    renderWithIntl(<TrialPriceTable state={{ status: 'error', retry }} />);

    expect(screen.getByTestId('trial-prices-error')).toHaveTextContent(
      'Não foi possível carregar os preços agora.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(retry).toHaveBeenCalledTimes(1);
  });
});
