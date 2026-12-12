// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { PriceCreateForm, tiersOf } from './PriceCreateForm';

const api = vi.hoisted(() => ({ createOperatorPrice: vi.fn() }));
vi.mock('@/features/billing/api/operator', () => api);

vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const renderForm = (initialCountry = 'BR') =>
  renderWithIntl(<PriceCreateForm initialCountry={initialCountry} />, {
    contextWrapper: Providers,
  });

beforeEach(() => {
  api.createOperatorPrice.mockReset();
  api.createOperatorPrice.mockResolvedValue({ priceId: 'p-1', versionId: 'v-1' });
  router.push.mockReset();
});

describe('PriceCreateForm', () => {
  it('knows the plans of each feature: two for the chatbot, one for the rest', () => {
    expect(tiersOf('CHATBOT')).toEqual(['BASIC', 'PLUS']);
    expect(tiersOf('HOTSITE')).toEqual(['STANDARD']);
  });

  it('shows the currency of the country read-only and follows a change of country', async () => {
    const user = userEvent.setup();
    renderForm();

    expect(screen.getByTestId('create-currency')).toHaveValue('BRL');
    expect(screen.getByTestId('create-currency')).toHaveAttribute('readonly');
    await user.selectOptions(screen.getByTestId('create-country'), 'US');

    expect(screen.getByTestId('create-currency')).toHaveValue('USD');
  });

  it('opens on the country it was given', () => {
    renderForm('US');

    expect(screen.getByTestId('create-country')).toHaveValue('US');
    expect(screen.getByTestId('create-currency')).toHaveValue('USD');
  });

  it('NEGATIVE: an unknown country falls back to Brazil', () => {
    renderForm('XX');

    expect(screen.getByTestId('create-country')).toHaveValue('BR');
  });

  it('offers the chatbot plans only for the chatbot', async () => {
    const user = userEvent.setup();
    renderForm();

    expect(screen.getByTestId('create-tier')).toHaveValue('STANDARD');
    await user.selectOptions(screen.getByTestId('create-feature'), 'CHATBOT');

    const tier = screen.getByTestId('create-tier') as HTMLSelectElement;
    expect([...tier.options].map((option) => option.value)).toEqual(['BASIC', 'PLUS']);
    expect(tier.value).toBe('BASIC');
  });

  it('creates the monthly price in minor units and returns to the list', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.selectOptions(screen.getByTestId('create-feature'), 'CHATBOT');
    await user.selectOptions(screen.getByTestId('create-tier'), 'PLUS');
    await user.type(screen.getByTestId('create-amount'), '79,00');
    await user.type(screen.getByTestId('create-reason'), 'Novo plano');

    await user.click(screen.getByTestId('create-submit'));

    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(api.createOperatorPrice).toHaveBeenCalledWith({
      featureKey: 'CHATBOT',
      tier: 'PLUS',
      countryCode: 'BR',
      cycle: 'MONTHLY',
      amountMinor: 7900,
      currency: 'BRL',
      reason: 'Novo plano',
    });
    const target = router.push.mock.calls[0]?.[0] as string;
    expect(target).toContain('done=create');
    expect(target).toContain('country=BR');
  });

  it('NEGATIVE: sends nothing without an amount and a reason', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByTestId('create-submit'));

    expect(await screen.findByText(/Informe um valor válido/)).toBeInTheDocument();
    expect(screen.getByText('Informe o motivo.')).toBeInTheDocument();
    expect(screen.getByTestId('create-amount')).toHaveAccessibleDescription(
      /Informe um valor válido/,
    );
    expect(screen.getByTestId('create-reason')).toHaveAccessibleDescription('Informe o motivo.');
    expect(api.createOperatorPrice).not.toHaveBeenCalled();
  });

  it('prints a price that already exists in the pane and stays on the form', async () => {
    const user = userEvent.setup();
    api.createOperatorPrice.mockRejectedValue(
      new ApiError(409, 'Problem', { code: 'BILLING_PRICE_ALREADY_EXISTS' }),
    );
    renderForm();
    await user.type(screen.getByTestId('create-amount'), '49');
    await user.type(screen.getByTestId('create-reason'), 'x');

    await user.click(screen.getByTestId('create-submit'));

    expect((await screen.findAllByTestId('create-feedback'))[0]).toHaveTextContent(
      'Já existe um preço para este recurso, país, plano e ciclo.',
    );
    expect(router.push).not.toHaveBeenCalled();
  });
});
