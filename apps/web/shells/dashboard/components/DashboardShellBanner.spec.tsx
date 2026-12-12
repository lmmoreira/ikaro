// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DismissedBannersProvider } from '@/features/billing/components/DismissedBannersProvider';
import { billingSummaryKey } from '@/features/billing/hooks/useBillingSummary';
import { makeBillingSummary } from '@/features/billing/test/billing-test-data';
import { getMessages } from '@/shared/lib/i18n/get-messages';
import { makeTestQueryClient } from '@/test-utils';
import type { DashboardShellContext } from '../model/dashboard-shell-context';
import { DashboardLayoutShell } from './DashboardLayoutShell';
import { DashboardSectionShell } from './DashboardSectionShell';

// The real wrappers every section layout renders, the real `DashboardShell` and the real banner: the
// chrome around them (sidebar, topbar, bars) is not what is under test. The eleven layouts reach
// one of the two wrappers or `DashboardShell` itself (`dashboard-layouts.contract.spec.ts`), so what
// they show is what these show.
vi.mock('./Sidebar', () => ({ Sidebar: () => <aside /> }));
vi.mock('./Topbar', () => ({ Topbar: () => <header /> }));
vi.mock('./BottomNav', () => ({ BottomNav: () => <nav /> }));
vi.mock('./MoreSheet', () => ({ MoreSheet: () => null }));

const navigation = vi.hoisted(() => ({ pathname: '/dashboard/bookings' }));
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }));

const getBillingSummary = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingSummary }));

const WRAPPERS = [
  ['DashboardSectionShell', DashboardSectionShell],
  ['DashboardLayoutShell', DashboardLayoutShell],
] as const;

let messages: DashboardShellContext['messages'];

beforeAll(async () => {
  messages = await getMessages('pt-BR');
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-26T15:00:00.000Z'));
  navigation.pathname = '/dashboard/bookings';
  getBillingSummary.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

function shellContext(role: 'STAFF' | 'MANAGER' = 'MANAGER'): DashboardShellContext {
  return {
    tenantName: 'BeloAuto Demo',
    tenantSlug: 'beloauto',
    tenantId: 't-1',
    userName: 'Ana Pereira',
    role,
    locale: 'pt-BR',
    messages,
    operational: true,
    isPlatformOwner: false,
    formatting: {
      locale: 'pt-BR',
      currency: 'BRL',
      currencySymbol: 'R$',
      timezone: 'America/Sao_Paulo',
      dateFormat: 'DD/MM/YYYY',
      timeFormat: '24h',
    },
    leadFormEnabled: false,
    lockedFeatures: [],
    routeFeature: null,
  };
}

function seededClient(): QueryClient {
  const client = makeTestQueryClient();
  client.setQueryData(
    billingSummaryKey('t-1'),
    makeBillingSummary({
      status: 'TRIALING',
      trialEndsAt: '2026-11-04T03:00:00.000Z',
      firstChargePaid: false,
      planConfirmationRequired: true,
      nextInvoiceIssuesAt: null,
      openCharge: null,
    }),
  );
  return client;
}

// The dismissal provider sits above every section, as `app/dashboard/layout.tsx` has it.
interface AppProps {
  readonly client: QueryClient;
  readonly Wrapper: (typeof WRAPPERS)[number][1];
  readonly shell: DashboardShellContext;
  readonly mounted?: boolean;
}

function App({ client, Wrapper, shell, mounted = true }: AppProps): React.JSX.Element {
  return (
    <QueryClientProvider client={client}>
      <DismissedBannersProvider>
        {mounted ? (
          <Wrapper shell={shell}>
            <p>Conteúdo da seção</p>
          </Wrapper>
        ) : null}
      </DismissedBannersProvider>
    </QueryClientProvider>
  );
}

describe.each(WRAPPERS)('%s with the real shell and banner', (_name, Wrapper) => {
  it('renders exactly one banner for a manager, above the page', () => {
    render(<App client={seededClient()} Wrapper={Wrapper} shell={shellContext()} />);

    expect(screen.getAllByTestId('subscription-banner')).toHaveLength(1);
    expect(screen.getByTestId('subscription-banner')).toHaveTextContent(
      'Faltam 9 dias do seu teste.',
    );
    expect(
      screen
        .getByTestId('subscription-banner')
        .compareDocumentPosition(screen.getByText('Conteúdo da seção')),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('renders none on the billing section', () => {
    navigation.pathname = '/dashboard/billing/cancel';
    render(<App client={seededClient()} Wrapper={Wrapper} shell={shellContext()} />);

    expect(screen.queryByTestId('subscription-banner')).not.toBeInTheDocument();
  });

  it('renders none for staff and asks for no summary', () => {
    render(<App client={makeTestQueryClient()} Wrapper={Wrapper} shell={shellContext('STAFF')} />);

    expect(screen.queryByTestId('subscription-banner')).not.toBeInTheDocument();
    expect(getBillingSummary).not.toHaveBeenCalled();
  });

  it('keeps the banner hidden when the section is left and another one is entered', async () => {
    const client = seededClient();
    const shell = shellContext();
    const { rerender } = render(<App client={client} Wrapper={Wrapper} shell={shell} />);

    await userEvent.click(screen.getByTestId('subscription-banner-dismiss'));
    expect(screen.queryByTestId('subscription-banner')).not.toBeInTheDocument();

    rerender(<App client={client} Wrapper={Wrapper} shell={shell} mounted={false} />);
    rerender(<App client={client} Wrapper={Wrapper} shell={shell} />);

    expect(screen.queryByTestId('subscription-banner')).not.toBeInTheDocument();
    expect(screen.getByText('Conteúdo da seção')).toBeInTheDocument();
  });

  it('shows it again under a fresh provider, which is what a reload gives', async () => {
    const client = seededClient();
    const shell = shellContext();
    const first = render(<App client={client} Wrapper={Wrapper} shell={shell} />);
    await userEvent.click(screen.getByTestId('subscription-banner-dismiss'));
    first.unmount();

    render(<App client={client} Wrapper={Wrapper} shell={shell} />);

    expect(screen.getByTestId('subscription-banner')).toBeInTheDocument();
  });
});
