// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import {
  DashboardTopbarStatusProvider,
  useDashboardTopbarStatus,
} from '@/shells/dashboard/components/topbar-status-context';
import { makeBillingSummary } from '../test/billing-test-data';
import { BillingPage } from './BillingPage';

const getBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({
  getBillingSummary,
  createPaymentLink: vi.fn(),
  reactivateBillingSubscription: vi.fn(),
  reportPaymentReturn: vi.fn(),
  getBillingIdentity: vi.fn().mockResolvedValue({ provisioning: true }),
  updateBillingIdentity: vi.fn(),
  getBillingPlan: vi.fn(),
  previewBillingPlan: vi.fn(),
  saveBillingPlan: vi.fn(),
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
  usePathname: () => '/dashboard/billing',
  useRouter: () => ({ push: vi.fn() }),
}));

// A spec that needs an earlier answer in the cache puts its client here before it renders.
let seededClient: QueryClient | null = null;

// Stands in for the dashboard topbar: the node the page's badge is drawn into.
function TopbarStatusProbe(): React.JSX.Element {
  return (
    <span data-testid="topbar-billing-status" ref={useDashboardTopbarStatus()?.setBadgeSlot} />
  );
}

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => seededClient ?? makeTestQueryClient());
  return (
    <QueryClientProvider client={client}>
      <DashboardTopbarStatusProvider>
        <TopbarStatusProbe />
        {children}
      </DashboardTopbarStatusProvider>
    </QueryClientProvider>
  );
}

function renderPage(talkToUsHref: string | null = null, locale = 'pt-BR') {
  return renderWithIntl(<BillingPage talkToUsHref={talkToUsHref} />, {
    locale,
    contextWrapper: Providers,
  });
}

function seed(answer: unknown) {
  seededClient = makeTestQueryClient();
  seededClient.setQueryData(['billing', 'summary', 't-1'], answer);
}

const topbarStatus = () => screen.getByTestId('topbar-billing-status');

const TONE_CLASS = {
  info: 'bg-tone-blue-tint',
  success: 'bg-tone-green-tint',
  warning: 'bg-tone-orange-tint',
  destructive: 'bg-destructive',
  neutral: 'bg-muted',
} as const;

// The badge the page drew into the topbar: its label, and the tone it is painted in.
function expectTopbarBadge(label: string, tone: keyof typeof TONE_CLASS): void {
  expect(topbarStatus()).toHaveTextContent(label);
  expect(within(topbarStatus()).getByTestId('topbar-status-badge')).toHaveClass(TONE_CLASS[tone]);
}

const retryButton = (testId: string) =>
  within(screen.getByTestId(testId)).getByRole('button', { name: 'Tentar novamente' });

beforeEach(() => {
  seededClient = null;
  vi.clearAllMocks();
  tenant.value = { tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' };
});

describe('BillingPage', () => {
  it('shows a skeleton while the first read is pending, then the tabs with no heading or badge in the body', async () => {
    getBillingSummary.mockResolvedValue(makeBillingSummary());
    renderPage();

    expect(screen.getByTestId('billing-skeleton')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(topbarStatus()).toBeEmptyDOMElement();

    expect(await screen.findByRole('tab', { name: 'Resumo' })).toBeInTheDocument();
    expect(screen.queryByTestId('billing-skeleton')).not.toBeInTheDocument();
    // The title and the status badge are the topbar's: the body draws neither.
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.getAllByTestId('topbar-status-badge')).toHaveLength(1);
    expectTopbarBadge('Ativa', 'success');
  });

  // The six badges (label and tone, in both locales), each reached from the summary state that
  // produces it.
  const BADGE_CASES = [
    [
      'Em teste|info',
      'Trial|info',
      { status: 'TRIALING' as const, planConfirmationRequired: true },
    ],
    ['Ativa|success', 'Active|success', { status: 'ACTIVE' as const }],
    ['Em atraso|warning', 'Past due|warning', { status: 'PAST_DUE' as const }],
    [
      'Suspensa|destructive',
      'Suspended|destructive',
      { status: 'SUSPENDED' as const, suspensionReason: 'NON_PAYMENT' as const },
    ],
    [
      'Cancelando|neutral',
      'Canceling|neutral',
      { status: 'ACTIVE' as const, cancelAt: '2026-11-09T02:59:59.999Z' },
    ],
    ['Isenta|neutral', 'Exempt|neutral', { exempt: true }],
  ] as const;

  it.each(BADGE_CASES)(
    'registers %s in the topbar for its summary',
    async (badge, _en, overrides) => {
      getBillingSummary.mockResolvedValue(makeBillingSummary(overrides));
      renderPage();

      await screen.findByRole('tab', { name: 'Resumo' });

      const [label, tone] = badge.split('|') as [string, keyof typeof TONE_CLASS];
      expectTopbarBadge(label, tone);
    },
  );

  it.each(BADGE_CASES)('registers %s in English: %s', async (_pt, badge, overrides) => {
    getBillingSummary.mockResolvedValue(makeBillingSummary(overrides));
    renderPage(null, 'en');

    await screen.findByRole('tab', { name: 'Summary' });

    const [label, tone] = badge.split('|') as [string, keyof typeof TONE_CLASS];
    expectTopbarBadge(label, tone);
  });

  // The probe lives beside the page, not inside it, so it outlives the unmount it is checking.
  it('clears the registered status when the ready page unmounts', async () => {
    function Toggle(): React.JSX.Element {
      const [shown, setShown] = React.useState(true);
      return (
        <>
          {shown && <BillingPage talkToUsHref={null} />}
          <button type="button" onClick={() => setShown(false)}>
            hide page
          </button>
        </>
      );
    }
    getBillingSummary.mockResolvedValue(makeBillingSummary({ status: 'PAST_DUE' }));
    renderWithIntl(<Toggle />, { locale: 'pt-BR', contextWrapper: Providers });
    await screen.findByRole('tab', { name: 'Resumo' });
    expectTopbarBadge('Em atraso', 'warning');

    await userEvent.click(screen.getByRole('button', { name: 'hide page' }));

    expect(screen.queryByRole('tab', { name: 'Resumo' })).not.toBeInTheDocument();
    expect(topbarStatus()).toBeEmptyDOMElement();
  });

  it('shows the load error with a retry that reads again and then shows the page', async () => {
    getBillingSummary.mockRejectedValueOnce(new Error('boom'));
    renderPage('/ikaro/booking');

    expect(await screen.findByTestId('billing-load-error')).toHaveTextContent(
      'Não foi possível carregar sua assinatura',
    );
    expect(topbarStatus()).toBeEmptyDOMElement();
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
      // The page was already loaded, so its last reading, and the status badge it set, stay.
      expectTopbarBadge('Ativa', 'success');

      getBillingSummary.mockResolvedValue(makeBillingSummary({ status: 'PAST_DUE' }));
      await userEvent.click(retryButton('billing-refresh-error'));

      await waitFor(() => expectTopbarBadge('Em atraso', 'warning'));
      expect(screen.queryByTestId('billing-refresh-error')).not.toBeInTheDocument();
    });

    it('says so for a cached provisioning answer too, never "preparing" alone', async () => {
      seed({ provisioning: true });
      getBillingSummary.mockRejectedValueOnce(new Error('down'));
      renderPage();

      expect(await screen.findByTestId('billing-refresh-error')).toBeInTheDocument();
      expect(screen.getByTestId('billing-provisioning')).toBeInTheDocument();
      expect(topbarStatus()).toBeEmptyDOMElement();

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
    expect(topbarStatus()).toBeEmptyDOMElement();

    getBillingSummary.mockResolvedValue(makeBillingSummary());
    await userEvent.click(retryButton('billing-provisioning'));

    expect(await screen.findByRole('tab', { name: 'Resumo' })).toBeInTheDocument();
  });

  it('is in English too', async () => {
    getBillingSummary.mockResolvedValue(makeBillingSummary());
    renderPage(null, 'en');

    expect(await screen.findByRole('tab', { name: 'Summary' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expectTopbarBadge('Active', 'success');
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

      expect(container.querySelector('[data-testid="billing-skeleton"]')).toBeNull();
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
      expect(topbarStatus()).toBeEmptyDOMElement();
      expect(getBillingSummary).not.toHaveBeenCalled();
      expect(screen.queryByText(/suspensa/i)).not.toBeInTheDocument();
    });
  });
});
