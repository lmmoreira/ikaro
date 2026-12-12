// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import { makeOperatorPrice } from '../../../test/operator-test-data';
import { PriceUnselectConfirm } from './PriceUnselectConfirm';

const api = vi.hoisted(() => ({ getOperatorPrices: vi.fn(), hideOperatorPrice: vi.fn() }));
vi.mock('@/features/billing/api/operator', () => api);

vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'own-tenant', tenantSlug: 'ikaro', role: 'MANAGER' }),
}));

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

vi.mock('@/shells/dashboard/components/TopbarStatusBadge', () => ({
  TopbarStatusBadge: ({ label }: { label: string }) => (
    <span data-testid="topbar-badge">{label}</span>
  ),
}));

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const renderConfirm = (featureKey = 'CHATBOT', tier = 'BASIC') =>
  renderWithIntl(<PriceUnselectConfirm featureKey={featureKey} countryCode="BR" tier={tier} />, {
    contextWrapper: Providers,
  });

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  router.push.mockReset();
  api.getOperatorPrices.mockResolvedValue({
    countryCode: 'BR',
    currency: 'BRL',
    items: [
      makeOperatorPrice({ featureKey: 'CHATBOT', tier: 'BASIC', amountMinor: 3900 }),
      makeOperatorPrice({ featureKey: 'BOOKING', selectable: false }),
    ],
  });
  api.hideOperatorPrice.mockResolvedValue({ priceId: 'p-1', selectable: false });
});

describe('PriceUnselectConfirm', () => {
  it('asks, names the price and what happens to whoever already has it', async () => {
    renderConfirm();

    expect(await screen.findByText('Parar de oferecer este preço?')).toBeInTheDocument();
    expect(screen.getByTestId('unselect-item')).toHaveTextContent(
      'Chatbot (Básico) · BR · R$ 39,00/mês',
    );
    expect(
      screen.getByText(/Quem já o tem continua sendo cobrado normalmente/),
    ).toBeInTheDocument();
    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Oferecido');
  });

  it('hides the price with the typed reason and returns to the list', async () => {
    const user = userEvent.setup();
    renderConfirm();
    await user.type(await screen.findByTestId('unselect-reason'), '  Plano descontinuado  ');

    await user.click(screen.getByTestId('unselect-confirm'));

    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(api.hideOperatorPrice).toHaveBeenCalledWith({
      featureKey: 'CHATBOT',
      tier: 'BASIC',
      countryCode: 'BR',
      cycle: 'MONTHLY',
      reason: 'Plano descontinuado',
    });
    const target = router.push.mock.calls[0]?.[0] as string;
    expect(target).toContain('done=unselect');
    expect(target).toContain('country=BR');
  });

  it('NEGATIVE: sends nothing without a reason', async () => {
    const user = userEvent.setup();
    renderConfirm();
    await screen.findByTestId('unselect-reason');

    await user.click(screen.getByTestId('unselect-confirm'));

    expect(await screen.findAllByText('Informe o motivo.')).not.toHaveLength(0);
    expect(screen.getByTestId('unselect-reason')).toHaveAccessibleDescription('Informe o motivo.');
    expect(api.hideOperatorPrice).not.toHaveBeenCalled();
  });

  it('prints a refusal from the backend in the pane and stays', async () => {
    const user = userEvent.setup();
    api.hideOperatorPrice.mockRejectedValue(new ApiError(500, 'Problem', {}));
    renderConfirm();
    await user.type(await screen.findByTestId('unselect-reason'), 'x');

    await user.click(screen.getByTestId('unselect-confirm'));

    expect((await screen.findAllByTestId('unselect-feedback'))[0]).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('NEGATIVE: a price that is already not offered has nothing to stop', async () => {
    renderConfirm('BOOKING', 'STANDARD');

    expect(await screen.findByTestId('unselect-already')).toBeInTheDocument();
    expect(screen.queryByTestId('unselect-confirm')).not.toBeInTheDocument();
  });

  it('says so for a price the country does not have', async () => {
    renderConfirm('LOYALTY', 'STANDARD');

    expect(await screen.findByTestId('unselect-not-found')).toBeInTheDocument();
  });

  it('shows a skeleton, then a retryable load error', async () => {
    api.getOperatorPrices.mockRejectedValue(new Error('boom'));
    renderConfirm();

    expect(screen.getByTestId('unselect-skeleton')).toBeInTheDocument();
    expect(await screen.findByTestId('unselect-load-error')).toBeInTheDocument();
  });
});
