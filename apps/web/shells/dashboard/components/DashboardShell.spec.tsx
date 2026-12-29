// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardShell } from './DashboardShell';

const navigation = vi.hoisted(() => ({ pathname: '/dashboard/bookings' }));
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

const bannerRenders = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/components/SubscriptionBanner', () => ({
  SubscriptionBanner: ({
    returnFocusRef,
  }: {
    readonly returnFocusRef: React.RefObject<HTMLElement | null>;
  }) => {
    bannerRenders();
    return (
      <button
        type="button"
        data-testid="subscription-banner"
        onClick={() => returnFocusRef.current?.focus()}
      >
        banner
      </button>
    );
  },
}));

vi.mock('./Sidebar', () => ({
  Sidebar: ({ nav }: { nav: { operational: boolean } }) => (
    <aside data-testid="sidebar" data-operational={String(nav.operational)} />
  ),
}));
vi.mock('./Topbar', () => ({ Topbar: () => <header data-testid="topbar" /> }));
vi.mock('./BottomNav', () => ({
  BottomNav: ({ onOpenSheet }: { onOpenSheet: () => void }) => (
    <button data-testid="bottom-nav-more" onClick={onOpenSheet}>
      Mais
    </button>
  ),
}));
vi.mock('./MoreSheet', () => ({
  MoreSheet: ({ open, onClose }: { open: boolean; onClose: () => void }) => (
    <div data-testid="more-sheet" data-open={String(open)}>
      <button onClick={onClose}>Fechar</button>
    </div>
  ),
}));

const DEFAULT_PROPS = {
  tenantName: 'Lavacar BH',
  tenantSlug: 'lavacar-bh',
  userName: 'Ana Pereira',
  leadFormEnabled: false,
  lockedFeatures: [],
  operational: true,
  isPlatformOwner: false,
} as const;

const STAFF = 'STAFF' as const;
const MANAGER = 'MANAGER' as const;

describe('DashboardShell', () => {
  it('renders provided children inside the main area', () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={STAFF}>
        <p>Conteúdo da página</p>
      </DashboardShell>,
    );

    expect(screen.getByText('Conteúdo da página')).toBeInTheDocument();
  });

  it('resolves the nav as operational unless the shell says the tenant is suspended', () => {
    const { rerender } = render(
      <DashboardShell {...DEFAULT_PROPS} role={MANAGER}>
        <div />
      </DashboardShell>,
    );
    expect(screen.getByTestId('sidebar')).toHaveAttribute('data-operational', 'true');

    rerender(
      <DashboardShell {...DEFAULT_PROPS} role={MANAGER} operational={false}>
        <div />
      </DashboardShell>,
    );

    expect(screen.getByTestId('sidebar')).toHaveAttribute('data-operational', 'false');
  });

  it('puts the skip link first and gives it the main area as its target', () => {
    const { container } = render(
      <DashboardShell {...DEFAULT_PROPS} role={STAFF}>
        <p>Conteúdo</p>
      </DashboardShell>,
    );

    const first = container.querySelector('a, button, [tabindex]');
    expect(first).toHaveAttribute('href', '#main-content');
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
  });

  it('renders Sidebar and Topbar', () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={STAFF}>
        children
      </DashboardShell>,
    );

    expect(screen.getByTestId('sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('topbar')).toBeInTheDocument();
  });

  it('marks the shell root so the border-colour default reaches the sidebar, content and bottom nav', () => {
    const { container } = render(
      <DashboardShell {...DEFAULT_PROPS} role={STAFF}>
        children
      </DashboardShell>,
    );

    expect(container.querySelector('[data-slot="dashboard-shell"]')).not.toBeNull();
  });

  it('paints the page area with the app-surface token, not a hex', () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={STAFF}>
        children
      </DashboardShell>,
    );

    expect(screen.getByText('children').closest('main')).toHaveClass('bg-surface-app');
  });

  it('renders MoreSheet for MANAGER role even when leadFormEnabled is false', () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={MANAGER}>
        children
      </DashboardShell>,
    );

    expect(screen.getByTestId('more-sheet')).toBeInTheDocument();
  });

  it('does not render MoreSheet for STAFF role when leadFormEnabled is false', () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={STAFF}>
        children
      </DashboardShell>,
    );

    expect(screen.queryByTestId('more-sheet')).not.toBeInTheDocument();
  });

  it('renders MoreSheet for STAFF role when leadFormEnabled is true', () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={STAFF} leadFormEnabled>
        children
      </DashboardShell>,
    );

    expect(screen.getByTestId('more-sheet')).toBeInTheDocument();
  });

  it('opens the MoreSheet when BottomNav triggers onOpenSheet', async () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={MANAGER}>
        children
      </DashboardShell>,
    );

    expect(screen.getByTestId('more-sheet')).toHaveAttribute('data-open', 'false');

    await userEvent.click(screen.getByTestId('bottom-nav-more'));

    expect(screen.getByTestId('more-sheet')).toHaveAttribute('data-open', 'true');
  });

  it('closes the MoreSheet when onClose is called', async () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={MANAGER}>
        children
      </DashboardShell>,
    );

    await userEvent.click(screen.getByTestId('bottom-nav-more'));
    expect(screen.getByTestId('more-sheet')).toHaveAttribute('data-open', 'true');

    await userEvent.click(screen.getByText('Fechar'));
    expect(screen.getByTestId('more-sheet')).toHaveAttribute('data-open', 'false');
  });
});

describe('DashboardShell — locked Leads (UC-125)', () => {
  it('renders MoreSheet for STAFF when Leads is shown locked', () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={STAFF} lockedFeatures={['LEAD_FORM']}>
        children
      </DashboardShell>,
    );

    expect(screen.getByTestId('more-sheet')).toBeInTheDocument();
  });

  it('keeps STAFF without MoreSheet when nothing about Leads is shown', () => {
    render(
      <DashboardShell {...DEFAULT_PROPS} role={STAFF} lockedFeatures={['LOYALTY']}>
        children
      </DashboardShell>,
    );

    expect(screen.queryByTestId('more-sheet')).not.toBeInTheDocument();
  });
});

describe('DashboardShell: the subscription banner (UC-130)', () => {
  beforeEach(() => {
    navigation.pathname = '/dashboard/bookings';
    bannerRenders.mockClear();
  });

  function renderShell(role: 'STAFF' | 'MANAGER' = MANAGER) {
    return render(
      <DashboardShell {...DEFAULT_PROPS} role={role}>
        <p>Conteúdo da página</p>
      </DashboardShell>,
    );
  }

  it('mounts exactly one banner for a manager, inside the page area and before the page', () => {
    renderShell();

    const banners = screen.getAllByTestId('subscription-banner');
    expect(banners).toHaveLength(1);
    const main = screen.getByText('Conteúdo da página').closest('main');
    expect(main).toContainElement(banners[0] ?? null);
    expect(banners[0]?.compareDocumentPosition(screen.getByText('Conteúdo da página'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('never mounts it for staff, so staff never ask for the manager-only summary', () => {
    renderShell(STAFF);

    expect(screen.queryByTestId('subscription-banner')).not.toBeInTheDocument();
    expect(bannerRenders).not.toHaveBeenCalled();
  });

  it.each([
    '/dashboard/billing',
    '/dashboard/billing/',
    '/dashboard/billing/cancel',
    '/dashboard/billing/discard',
    '/dashboard/billing/history',
  ])('leaves it out of the billing section (%s), which carries the same alerts', (pathname) => {
    navigation.pathname = pathname;
    renderShell();

    expect(screen.queryByTestId('subscription-banner')).not.toBeInTheDocument();
    expect(bannerRenders).not.toHaveBeenCalled();
  });

  it.each([
    '/dashboard/bookings',
    '/dashboard/schedule',
    '/dashboard/settings',
    '/dashboard/billing-other',
  ])('shows it on %s', (pathname) => {
    navigation.pathname = pathname;
    renderShell();

    expect(screen.getByTestId('subscription-banner')).toBeInTheDocument();
  });

  it('makes the page area focusable by script only, and hands the banner a way to focus it', async () => {
    renderShell();
    const main = screen.getByText('Conteúdo da página').closest('main');

    expect(main).toHaveAttribute('tabindex', '-1');

    await userEvent.click(screen.getByTestId('subscription-banner'));

    expect(main).toHaveFocus();
  });
});
