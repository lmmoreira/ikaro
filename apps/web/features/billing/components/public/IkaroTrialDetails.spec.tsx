// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicPricesOfferedResponse } from '@ikaro/types';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { IkaroTrialDetails } from './IkaroTrialDetails';

const getPublicPrices = vi.hoisted(() => vi.fn());
vi.mock('../../api/public-prices', () => ({ getPublicPrices }));

const prices: PublicPricesOfferedResponse = {
  countryCode: 'BR',
  currency: 'BRL',
  taxBehavior: 'INCLUSIVE',
  items: [{ featureKey: 'HOTSITE', tier: 'STANDARD', amountMinor: 4900 }],
};

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <QueryClientProvider client={makeTestQueryClient()}>{children}</QueryClientProvider>;
}

function renderDetails(initialPrices: PublicPricesOfferedResponse | null, locale = 'pt-BR') {
  return renderWithIntl(
    <IkaroTrialDetails brandName="Ikaro" homeHref="/ikaro" initialPrices={initialPrices} />,
    { locale, contextWrapper: Providers },
  );
}

beforeEach(() => {
  getPublicPrices.mockReset();
});

describe('IkaroTrialDetails', () => {
  it('shows the title, the prices the server read and the way into the signup (02)', () => {
    renderDetails(prices);

    expect(screen.getByRole('heading', { name: 'Teste grátis por 14 dias' })).toBeInTheDocument();
    expect(screen.getByTestId('trial-prices')).toBeInTheDocument();
    expect(screen.getByTestId('trial-start')).toHaveAttribute('href', '/ikaro-trial/signup');
    expect(screen.getByTestId('trial-back')).toHaveAttribute('href', '/ikaro');
    expect(getPublicPrices).not.toHaveBeenCalled();
  });

  it('loads the prices from the browser when the server read failed (02c)', async () => {
    getPublicPrices.mockResolvedValue(prices);

    renderDetails(null);
    expect(screen.getByTestId('trial-prices-loading')).toBeInTheDocument();

    expect(await screen.findByTestId('trial-prices')).toBeInTheDocument();
    expect(getPublicPrices).toHaveBeenCalledWith('BR');
  });

  it('shows the error notice and still lets the visitor start the trial (02d)', async () => {
    getPublicPrices.mockRejectedValue(new Error('network'));

    renderDetails(null);

    expect(await screen.findByTestId('trial-prices-error')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('trial-start')).toBeEnabled());
    expect(screen.getByTestId('trial-start')).toHaveAttribute('href', '/ikaro-trial/signup');
  });

  it('paints the owner background itself', () => {
    const { container } = renderDetails(prices);

    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'var(--ba-background)',
    );
  });

  it('renders in English', () => {
    renderDetails(prices, 'en');

    expect(screen.getByRole('heading', { name: 'Free 14-day trial' })).toBeInTheDocument();
    expect(screen.getByTestId('trial-start')).toHaveTextContent('Start free trial');
  });
});
