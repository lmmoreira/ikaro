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

function renderPage(talkToUsHref: string | null = null, locale = 'pt-BR') {
  return renderWithIntl(<BillingPage talkToUsHref={talkToUsHref} />, {
    locale,
    contextWrapper: Providers,
  });
}

function seed(answer: unknown) {
  seededClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seededClient.setQueryData(['billing', 'summary', 't-1'], answer);
}

const retryButton = (testId: string) =>
  within(screen.getByTestId(testId)).getByRole('button', { name: 'Tentar novamente' });

beforeEach(() => {
  seededClient = null;
  vi.clearAllMocks();
  tenant.value = { tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' };
});

describe('BillingPage', () => {
  it('shows a skeleton while the first read is pending, then the heading, badge and tabs', async () => {
    getBillingSummary.mockResolvedValue(makeBillingSummary());
    renderPage();

    expect(screen.getByTestId('billing-skeleton')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();

    expect(await screen.findByRole('heading', { name: 'Assinatura' })).toBeInTheDocument();
    expect(screen.getByTestId('billing-status-badge')).toHaveTextContent('Ativa');
    expect(screen.getByRole('tab', { name: 'Resumo' })).toBeInTheDocument();
    expect(screen.queryByTestId('billing-skeleton')).not.toBeInTheDocument();
  });

  it('shows the load error with a retry that reads again and then shows the page', async () => {
    getBillingSummary.mockRejectedValueOnce(new Error('boom'));
    renderPage('/ikaro/booking');

    expect(await screen.findByTestId('billing-load-error')).toHaveTextContent(
      'Não foi possível carregar sua assinatura',
    );
    expect(screen.getByRole('link', { name: 'Falar com a gente' })).toHaveAttribute(
      'href',
      '/ikaro/booking',
    );

    getBillingSummary.mockResolvedValue(makeBillingSummary());
    await userEvent.click(retryButton('billing-load-error'));

    expect(await screen.findByRole('tab', { name: 'Resumo' })).toBeInTheDocument();
  });

  it('shows the load error with no "Falar com a gente" while the owner slug is not configured', async () => {
    getBillingSummary.mockRejectedValue(new Error('boom'));
    renderPage(null);

    expect(await screen.findByTestId('billing-load-error')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Falar com a gente' })).not.toBeInTheDocument();
  });

  // The failure family of a cached answer, one rule for every state: the last reading stays on screen
  // with a message that the refresh failed and a retry, never the old status as if it were current.
  describe('a failed refresh of a cached answer', () => {
    it('keeps the last reading and says so, and a retry that works replaces both', async () => {
      seed(makeBillingSummary({ status: 'ACTIVE' }));
      getBillingSummary.mockRejectedValueOnce(new Error('down'));
      renderPage();

      expect(await screen.findByTestId('billing-refresh-error')).toHaveTextContent(
        'Não foi possível atualizar a assinatura',
      );
      expect(screen.getByTestId('billing-status-badge')).toHaveTextContent('Ativa');

      getBillingSummary.mockResolvedValue(makeBillingSummary({ status: 'PAST_DUE' }));
      await userEvent.click(retryButton('billing-refresh-error'));

      await waitFor(() =>
        expect(screen.getByTestId('billing-status-badge')).toHaveTextContent('Em atraso'),
      );
      expect(screen.queryByTestId('billing-refresh-error')).not.toBeInTheDocument();
    });

    it('says so for a cached provisioning answer too, never "preparing" alone', async () => {
      seed({ provisioning: true });
      getBillingSummary.mockRejectedValueOnce(new Error('down'));
      renderPage();

      expect(await screen.findByTestId('billing-refresh-error')).toBeInTheDocument();
      expect(screen.getByTestId('billing-provisioning')).toBeInTheDocument();

      getBillingSummary.mockResolvedValue(makeBillingSummary());
      await userEvent.click(retryButton('billing-refresh-error'));

      expect(await screen.findByRole('tab', { name: 'Resumo' })).toBeInTheDocument();
      expect(screen.queryByTestId('billing-refresh-error')).not.toBeInTheDocument();
      expect(screen.queryByTestId('billing-provisioning')).not.toBeInTheDocument();
    });

    it('shows no refresh error while the reads are good', async () => {
      getBillingSummary.mockResolvedValue(makeBillingSummary());
      renderPage();

      await screen.findByRole('tab', { name: 'Resumo' });

      expect(screen.queryByTestId('billing-refresh-error')).not.toBeInTheDocument();
    });
  });

  it('shows "preparando sua conta" with a retry for the provisioning window, never the error', async () => {
    getBillingSummary.mockResolvedValue({ provisioning: true });
    renderPage();

    expect(await screen.findByTestId('billing-provisioning')).toHaveTextContent(
      'Estamos preparando sua conta',
    );
    expect(screen.queryByTestId('billing-load-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('billing-refresh-error')).not.toBeInTheDocument();

    getBillingSummary.mockResolvedValue(makeBillingSummary());
    await userEvent.click(retryButton('billing-provisioning'));

    expect(await screen.findByRole('tab', { name: 'Resumo' })).toBeInTheDocument();
  });

  it('is in English too', async () => {
    getBillingSummary.mockResolvedValue(makeBillingSummary());
    renderPage(null, 'en');

    expect(await screen.findByRole('heading', { name: 'Subscription' })).toBeInTheDocument();
    expect(screen.getByTestId('billing-status-badge')).toHaveTextContent('Active');
  });

  // Named negative guarantee: without the MANAGER role the page draws nothing and asks for nothing,
  // so no suspension reason, amount or plan reaches a staff or customer session.
  describe.each([['STAFF' as const], [undefined]])('with the role %s', (role) => {
    it('renders nothing and makes no request, even for a suspended account', () => {
      tenant.value = { tenantId: 't-1', tenantSlug: 'lavacar', role };
      getBillingSummary.mockResolvedValue(
        makeBillingSummary({ status: 'SUSPENDED', suspensionReason: 'NON_PAYMENT' }),
      );
      const { container } = renderPage();

      expect(container).toBeEmptyDOMElement();
      expect(getBillingSummary).not.toHaveBeenCalled();
      expect(screen.queryByText(/suspensa/i)).not.toBeInTheDocument();
    });
  });
});
