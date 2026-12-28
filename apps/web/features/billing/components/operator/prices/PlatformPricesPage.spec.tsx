// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeOperatorPrice } from '../../../test/operator-test-data';
import { PlatformPricesPage } from './PlatformPricesPage';

const api = vi.hoisted(() => ({ getOperatorPrices: vi.fn() }));
vi.mock('@/features/billing/api/operator', () => api);

vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));

const search = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search.value),
  useRouter: () => ({ push: vi.fn() }),
}));

// A test id is static; the part that varies sits in a data attribute (E2E-3).
const byData = (testId: string, attr: string, value: string): HTMLElement => {
  const found = screen.getAllByTestId(testId).find((el) => el.getAttribute(attr) === value);
  if (found === undefined) throw new Error(`no ${testId} with ${attr}=${value}`);
  return found;
};

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const row = (feature: string, tier: string): HTMLElement => {
  const found = screen
    .getAllByTestId('price-row')
    .find((el) => el.dataset.feature === feature && el.dataset.tier === tier);
  if (found === undefined) throw new Error(`no price row ${feature}/${tier}`);
  return found;
};

const render = (locale = 'pt-BR') =>
  renderWithIntl(<PlatformPricesPage />, { locale, contextWrapper: Providers });

const BR = {
  countryCode: 'BR',
  currency: 'BRL',
  items: [
    makeOperatorPrice(),
    makeOperatorPrice({ featureKey: 'CHATBOT', tier: 'PLUS', amountMinor: 7900 }),
    makeOperatorPrice({
      featureKey: 'BOOKING',
      amountMinor: 10900,
      selectable: false,
      upcoming: { amountMinor: 11900, effectiveFrom: '2027-02-01', announcedAt: null },
    }),
  ],
};

beforeEach(() => {
  api.getOperatorPrices.mockReset();
  api.getOperatorPrices.mockResolvedValue(BR);
  search.value = '';
});

describe('PlatformPricesPage', () => {
  it('lists the prices of Brazil with their amount, plan and offered state', async () => {
    render();

    expect(await waitFor(() => row('HOTSITE', 'STANDARD'))).toBeInTheDocument();
    const hotsite = row('HOTSITE', 'STANDARD');
    expect(hotsite).toHaveTextContent('R$ 49,00');
    expect(hotsite).toHaveTextContent('Plano Padrão · HOTSITE · mensal');
    expect(row('CHATBOT', 'PLUS')).toHaveTextContent('Plano Plus · CHATBOT');
    expect(api.getOperatorPrices).toHaveBeenCalledWith('BR');
  });

  it('shows the next scheduled price and hides "Parar de oferecer" on a price not offered', async () => {
    render();
    await waitFor(() => row('BOOKING', 'STANDARD'));

    const booking = row('BOOKING', 'STANDARD');
    expect(booking).toHaveTextContent('Próximo preço: R$ 119,00 a partir de 01/02/2027');
    expect(booking).toHaveTextContent('Não oferecido a novos');
    expect(booking.querySelector('[data-testid="price-action-unselect"]')).toBeNull();
    expect(row('HOTSITE', 'STANDARD')).toContainElement(
      screen.getAllByTestId('price-action-unselect')[0] ?? null,
    );
  });

  it('links each row to its own schedule and stop-offering pages', async () => {
    render();
    await waitFor(() => row('CHATBOT', 'PLUS'));

    const chatbotRow = row('CHATBOT', 'PLUS');
    expect(chatbotRow.querySelector('[data-testid="price-action-schedule"]')).toHaveAttribute(
      'href',
      '/dashboard/platform/prices/CHATBOT/BR/PLUS/schedule',
    );
    expect(chatbotRow.querySelector('[data-testid="price-action-unselect"]')).toHaveAttribute(
      'href',
      '/dashboard/platform/prices/CHATBOT/BR/PLUS/unselect',
    );
  });

  it('links the adjustment of the country shown', async () => {
    render();
    await waitFor(() => row('HOTSITE', 'STANDARD'));

    expect(screen.getByTestId('prices-adjust-all')).toHaveAttribute(
      'href',
      '/dashboard/platform/prices/adjust?country=BR',
    );
  });

  it('reads the other country when its tab is chosen and writes its currency', async () => {
    const user = userEvent.setup();
    api.getOperatorPrices.mockImplementation(async (country: string) =>
      country === 'US'
        ? {
            countryCode: 'US',
            currency: 'USD',
            items: [makeOperatorPrice({ currency: 'USD', amountMinor: 1900 })],
          }
        : BR,
    );
    render();
    await waitFor(() => row('HOTSITE', 'STANDARD'));

    await user.click(byData('prices-country', 'data-country', 'US'));

    expect(await screen.findByText(/US\$\s?19,00/)).toBeInTheDocument();
    expect(byData('prices-country', 'data-country', 'US')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('prices-adjust-all')).toHaveAttribute(
      'href',
      '/dashboard/platform/prices/adjust?country=US',
    );
  });

  it('opens on the country named in the URL', async () => {
    search.value = 'country=US';
    render();

    await waitFor(() => byData('prices-country', 'data-country', 'US'));
    expect(api.getOperatorPrices).toHaveBeenCalledWith('US');
  });

  it('NEGATIVE: ignores a country that is not sold', async () => {
    search.value = 'country=XX';
    render();
    await waitFor(() => row('HOTSITE', 'STANDARD'));

    expect(api.getOperatorPrices).toHaveBeenCalledWith('BR');
    expect(api.getOperatorPrices).not.toHaveBeenCalledWith('XX');
  });

  it('shows what the page that just finished did', async () => {
    search.value = 'done=adjust&versions=6&tenants=14&date=2027-02-01';
    render();

    expect(await screen.findByTestId('prices-done')).toHaveTextContent(
      '6 preços mudam em 01/02/2027. 14 contas foram avisadas por e-mail.',
    );
  });

  it('writes a scheduled price with its amount in the list currency', async () => {
    search.value = 'done=schedule&name=Hotsite&amount=5400&date=2027-02-01&tenants=9';
    render();

    expect(await screen.findByTestId('prices-done')).toHaveTextContent(
      'Hotsite passa a R$ 54,00 em 01/02/2027. 9 contas foram avisadas por e-mail.',
    );
  });

  it('NEGATIVE: an unknown `done` value prints nothing', async () => {
    search.value = 'done=<b>x</b>';
    render();
    await waitFor(() => row('HOTSITE', 'STANDARD'));

    expect(screen.queryByTestId('prices-done')).not.toBeInTheDocument();
  });

  it('shows skeleton rows while loading', () => {
    api.getOperatorPrices.mockReturnValue(new Promise(() => undefined));
    render();

    const skeleton = screen.getByTestId('prices-skeleton');
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
    expect(within(skeleton).getByText('Carregando...')).toHaveClass('sr-only');
    expect(skeleton.querySelector('.animate-pulse')).not.toBeNull();
  });

  it('shows a retryable load error', async () => {
    const user = userEvent.setup();
    api.getOperatorPrices.mockRejectedValue(new Error('boom'));
    render();

    expect(await screen.findByTestId('prices-load-error')).toHaveTextContent(
      'Não foi possível carregar os preços',
    );
    api.getOperatorPrices.mockResolvedValue(BR);
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await waitFor(() => row('HOTSITE', 'STANDARD'))).toBeInTheDocument();
  });

  it('says so when a country has no prices', async () => {
    api.getOperatorPrices.mockResolvedValue({ countryCode: 'BR', currency: 'BRL', items: [] });
    render();

    const empty = await screen.findByTestId('prices-empty');
    expect(empty).toHaveTextContent('Nenhum preço neste país.');
    expect(within(empty).getByText('Nenhum preço neste país.')).toHaveClass(
      'text-sm',
      'font-semibold',
      'text-foreground',
    );
  });

  it('speaks English in the English locale', async () => {
    render('en');

    expect(await screen.findByTestId('prices-adjust-all')).toHaveTextContent('Adjust all prices');
  });
});
