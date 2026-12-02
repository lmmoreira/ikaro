// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { makeBillingSummary } from '../test/billing-test-data';
import { BillingPage } from './BillingPage';

const getBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({
  getBillingSummary,
  getBillingCharges: vi.fn().mockResolvedValue({
    items: [],
    pagination: { limit: 5, offset: 0, total: 0, hasMore: false },
  }),
}));

const tenant = vi.hoisted(() => ({
  value: {
    tenantId: 't-1',
    tenantSlug: 'lavacar',
    role: 'MANAGER' as 'MANAGER' | 'STAFF' | undefined,
  },
}));
vi.mock('@/providers/tenant-provider', () => ({ useTenant: () => tenant.value }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(''),
}));

// A spec that needs an earlier answer in the cache puts its client here before it renders.
let seededClient: QueryClient | null = null;

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(
    () => seededClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderPage(props: React.ComponentProps<typeof BillingPage>) {
  return renderWithIntl(<BillingPage {...props} />, { contextWrapper: Providers });
}

beforeEach(() => {
  seededClient = null;
  vi.clearAllMocks();
  tenant.value = { tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' };
});

describe('BillingPage', () => {
  it('draws the heading, the status badge and the tabs from the server read', () => {
    renderPage({ initialSummary: makeBillingSummary(), talkToUsHref: null });

    expect(screen.getByRole('heading', { name: 'Assinatura' })).toBeInTheDocument();
    expect(screen.getByTestId('billing-status-badge')).toHaveTextContent('Ativa');
    expect(screen.getByRole('tab', { name: 'Resumo' })).toBeInTheDocument();
    expect(getBillingSummary).not.toHaveBeenCalled();
  });

  it('shows a skeleton while the first read is pending', () => {
    getBillingSummary.mockReturnValue(new Promise(() => undefined));
    renderPage({ talkToUsHref: null });

    expect(screen.getByTestId('billing-skeleton')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('shows the load error with a retry that reads again and then shows the page', async () => {
    getBillingSummary.mockRejectedValueOnce(new Error('boom'));
    renderPage({ talkToUsHref: '/ikaro/booking' });

    expect(await screen.findByTestId('billing-load-error')).toHaveTextContent(
      'Não foi possível carregar sua assinatura',
    );
    expect(screen.getByRole('link', { name: 'Falar com a gente' })).toHaveAttribute(
      'href',
      '/ikaro/booking',
    );

    getBillingSummary.mockResolvedValue(makeBillingSummary());
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByRole('tab', { name: 'Resumo' })).toBeInTheDocument();
  });

  it('shows the load error with no "Falar com a gente" while the owner slug is not configured', async () => {
    getBillingSummary.mockRejectedValue(new Error('boom'));
    renderPage({ talkToUsHref: null });

    expect(await screen.findByTestId('billing-load-error')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Falar com a gente' })).not.toBeInTheDocument();
  });

  // A failed server read hands the page no initial data: the page reads it itself and shows the same
  // retry, so the failure never escapes the layout.
  it('reads the summary itself when the server read failed', async () => {
    getBillingSummary.mockResolvedValue(makeBillingSummary({ status: 'PAST_DUE' }));
    renderPage({ talkToUsHref: null });

    await waitFor(() =>
      expect(screen.getByTestId('billing-status-badge')).toHaveTextContent('Em atraso'),
    );
  });

  // A revisit whose server read failed while an earlier answer is cached: the last reading stays, with
  // a message that the refresh failed and a retry, never the old status as if it were current.
  it('keeps the last reading and says the refresh failed, with a retry that recovers', async () => {
    seededClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    seededClient.setQueryData(
      ['billing', 'summary', 't-1'],
      makeBillingSummary({ status: 'ACTIVE' }),
    );
    getBillingSummary.mockRejectedValueOnce(new Error('down'));
    renderPage({ talkToUsHref: null });

    expect(await screen.findByTestId('billing-refresh-error')).toHaveTextContent(
      'Não foi possível atualizar a assinatura',
    );
    expect(screen.getByTestId('billing-status-badge')).toHaveTextContent('Ativa');

    getBillingSummary.mockResolvedValue(makeBillingSummary({ status: 'PAST_DUE' }));
    await userEvent.click(
      within(screen.getByTestId('billing-refresh-error')).getByRole('button', {
        name: 'Tentar novamente',
      }),
    );

    await waitFor(() =>
      expect(screen.getByTestId('billing-status-badge')).toHaveTextContent('Em atraso'),
    );
    expect(screen.queryByTestId('billing-refresh-error')).not.toBeInTheDocument();
  });

  it('shows no refresh error while the server read is good', () => {
    renderPage({ initialSummary: makeBillingSummary(), talkToUsHref: null });

    expect(screen.queryByTestId('billing-refresh-error')).not.toBeInTheDocument();
  });

  it('shows "preparando sua conta" with a retry for the provisioning window, never the error', async () => {
    renderPage({ initialSummary: { provisioning: true }, talkToUsHref: null });

    expect(screen.getByTestId('billing-provisioning')).toHaveTextContent(
      'Estamos preparando sua conta',
    );
    expect(screen.queryByTestId('billing-load-error')).not.toBeInTheDocument();

    getBillingSummary.mockResolvedValue(makeBillingSummary());
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByRole('tab', { name: 'Resumo' })).toBeInTheDocument();
  });

  it('is in English too', () => {
    renderWithIntl(<BillingPage initialSummary={makeBillingSummary()} talkToUsHref={null} />, {
      locale: 'en',
      contextWrapper: Providers,
    });

    expect(screen.getByRole('heading', { name: 'Subscription' })).toBeInTheDocument();
    expect(screen.getByTestId('billing-status-badge')).toHaveTextContent('Active');
  });

  // Named negative guarantee: without the MANAGER role the page draws nothing and asks for nothing,
  // so no suspension reason, amount or plan reaches a staff or customer session.
  describe.each([['STAFF' as const], [undefined]])('with the role %s', (role) => {
    it('renders nothing and makes no request, even for a suspended account', () => {
      tenant.value = { tenantId: 't-1', tenantSlug: 'lavacar', role };
      const { container } = renderPage({
        initialSummary: makeBillingSummary({
          status: 'SUSPENDED',
          suspensionReason: 'NON_PAYMENT',
        }),
        talkToUsHref: null,
      });

      expect(container).toBeEmptyDOMElement();
      expect(getBillingSummary).not.toHaveBeenCalled();
      expect(screen.queryByText(/suspensa/i)).not.toBeInTheDocument();
    });
  });
});
