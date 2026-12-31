// @vitest-environment jsdom
import type { ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPublicEnv, renderUnderNavigationGuard, stubPublicEnv } from '@/test-utils';
import { resolveDashboardNav } from '@/shells/dashboard/model/dashboard-nav';
import { Sidebar as SidebarView } from './Sidebar';

// The shell resolves the navigation once and hands it to the sidebar; these cases state the facts
// (role, the lead-form switch, the locked features) and let the registry resolve them, as the shell
// does.
type SidebarProps = Omit<ComponentProps<typeof SidebarView>, 'nav'> & {
  readonly leadFormEnabled: boolean;
  readonly operational?: boolean;
  readonly isPlatformOwner?: boolean;
};

function Sidebar({
  leadFormEnabled,
  operational,
  isPlatformOwner,
  ...props
}: SidebarProps): React.JSX.Element {
  const nav = resolveDashboardNav({
    role: props.role,
    lockedFeatures: props.lockedFeatures,
    toggles: { leadForm: leadFormEnabled },
    operational,
    isPlatformOwner,
  });
  return <SidebarView {...props} nav={nav} />;
}

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const map: Record<string, string> = {
      'nav.bookings': 'Agenda',
      'nav.schedulingExceptions': 'Reservas a resolver',
      'nav.schedule': 'Horários',
      'nav.services': 'Serviços',
      'nav.loyalty': 'Fidelidade',
      'nav.leads': 'Leads',
      'nav.resources': 'Recursos',
      'nav.team': 'Equipe',
      'nav.settings': 'Configurações',
      'nav.billing': 'Assinatura',
      'nav.hotsite': 'Hotsite',
      'nav.managerOnly': 'Somente Gerente',
      'nav.platformOnly': 'Somente Ikaro',
      'nav.mainNavigation': 'Navegação principal',
      'nav.platformAccounts': 'Contas',
      'nav.platformPrices': 'Preços',
      'sidebar.roleManager': 'Gerente',
      'sidebar.roleStaff': 'Staff',
      'sidebar.signOut': 'Sair',
    };
    return map[key] ?? key;
  },
}));

const openCount = vi.hoisted(() => ({ value: 3 as number | undefined }));
const countQuery = vi.hoisted(() => vi.fn());
vi.mock('@/features/booking/hooks/useSchedulingExceptions', () => ({
  useOpenSchedulingExceptionsCount: () => {
    countQuery();
    return { data: openCount.value };
  },
}));

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }));
import { usePathname } from 'next/navigation';

const STAFF = 'STAFF' as const;
const MANAGER = 'MANAGER' as const;

beforeEach(() => {
  openCount.value = 3;
  countQuery.mockClear();
  vi.mocked(usePathname).mockReturnValue('/dashboard/bookings');
  stubPublicEnv({ NEXT_PUBLIC_BFF_URL: 'http://bff:3002/v1' });
});

afterEach(() => {
  clearPublicEnv();
});

describe('Sidebar', () => {
  it('paints the rail with the sidebar token, not a hex', () => {
    const { container } = render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana Pereira"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(container.querySelector('aside')).toHaveClass('bg-sidebar');
  });

  it('names every navigation landmark, so a screen reader can tell them apart (WCAG 1.3.1)', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana Pereira"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    const names = screen
      .getAllByRole('navigation')
      .map((nav) => nav.getAttribute('aria-label') ?? nav.getAttribute('aria-labelledby'));
    expect(names).toHaveLength(2);
    expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeInTheDocument();
    // The manager group is named by the heading above it, not by a second copy of the words.
    expect(screen.getByRole('navigation', { name: 'Somente Gerente' })).toBeInTheDocument();
    // The rail itself is named too: a form page has a second complementary landmark, its action pane.
    expect(screen.getByRole('complementary', { name: 'Navegação principal' })).toBeInTheDocument();
  });

  it('renders tenant name and @slug', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana Pereira"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByText('Lavacar BH')).toBeInTheDocument();
    expect(screen.getByText('@lavacar-bh')).toBeInTheDocument();
  });

  it('draws its quiet text at white/50 (5.2:1 on the rail), never the 3.8:1 and 3.2:1 of white/40 and white/35', () => {
    const { container } = render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana Pereira"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
        isPlatformOwner
      />,
    );

    expect(screen.getByText('@lavacar-bh')).toHaveClass('text-white/50');
    // The manager section and the platform section each carry a label.
    const sectionLabels = container.querySelectorAll('p.uppercase');
    expect(sectionLabels).toHaveLength(2);
    for (const label of sectionLabels) expect(label).toHaveClass('text-white/50');
    expect(screen.getByTitle('Sair')).toHaveClass('text-white/50', 'hover:text-white/75');
    expect(container.innerHTML).not.toContain('text-white/40');
    expect(container.innerHTML).not.toContain('text-white/35');
  });

  it('renders user initials in the footer avatar', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Carlos Gomes"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByText('CG')).toBeInTheDocument();
  });

  it('renders the core nav items for all roles', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByText('Agenda')).toBeInTheDocument();
    expect(screen.getByText('Horários')).toBeInTheDocument();
    expect(screen.getByText('Serviços')).toBeInTheDocument();
    expect(screen.getByText('Fidelidade')).toBeInTheDocument();
  });

  it('shows the manager-only section for MANAGER role', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Carlos"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByText('Recursos')).toBeInTheDocument();
    expect(screen.getByText('Equipe')).toBeInTheDocument();
    expect(screen.getByText('Configurações')).toBeInTheDocument();
    expect(screen.getByText('Hotsite')).toBeInTheDocument();
    expect(screen.getByText('Somente Gerente')).toBeInTheDocument();
  });

  it('shows the Assinatura entry to a MANAGER, linking to the billing page, even for a suspended tenant', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Carlos"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={['HOTSITE', 'BOOKING', 'LOYALTY', 'CHATBOT', 'LEAD_FORM']}
      />,
    );

    const entry = screen.getByTestId('sidebar-nav-billing');
    expect(entry).toHaveTextContent('Assinatura');
    expect(entry).toHaveAttribute('href', '/dashboard/billing');
  });

  it('hides the manager-only section for STAFF role', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(screen.queryByText('Recursos')).not.toBeInTheDocument();
    expect(screen.queryByText('Equipe')).not.toBeInTheDocument();
    expect(screen.queryByText('Assinatura')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-nav-billing')).not.toBeInTheDocument();
    expect(screen.queryByText('Somente Gerente')).not.toBeInTheDocument();
  });

  it('shows the logout link pointing to the BFF logout route', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    const logoutLink = screen.getByTitle('Sair');
    expect(logoutLink).toHaveAttribute(
      'href',
      'http://bff:3002/v1/auth/logout?tenantSlug=lavacar-bh',
    );
  });

  it('applies active class to the item matching the current pathname', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/services');
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    const servicesLink = screen.getByText('Serviços').closest('a');
    expect(servicesLink?.className).toContain('bg-blue-600');
    expect(servicesLink).toHaveAttribute('aria-current', 'page');

    const agendaLink = screen.getByText('Agenda').closest('a');
    expect(agendaLink?.className).not.toContain('bg-blue-600');
    expect(agendaLink).not.toHaveAttribute('aria-current');
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('uses "?" as initials when userName is null', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName={null}
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByText('?')).toBeInTheDocument();
  });

  it('hides "Leads" from the main nav for both roles when leadFormEnabled is false', () => {
    const { rerender } = render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );
    expect(screen.queryByText('Leads')).not.toBeInTheDocument();

    rerender(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Carlos"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );
    expect(screen.queryByText('Leads')).not.toBeInTheDocument();
  });

  it('shows "Leads" in the main nav (not the manager-only section) for both roles when leadFormEnabled is true', () => {
    const { rerender } = render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana"
        role={STAFF}
        leadFormEnabled={true}
        lockedFeatures={[]}
      />,
    );
    expect(screen.getByText('Leads').closest('a')).toHaveAttribute('href', '/dashboard/leads');

    rerender(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Carlos"
        role={MANAGER}
        leadFormEnabled={true}
        lockedFeatures={[]}
      />,
    );
    const leadsLink = screen.getByText('Leads').closest('a');
    expect(leadsLink).toHaveAttribute('href', '/dashboard/leads');
    // Still rendered inside the main nav, not the "Somente Gerente" section.
    const managerOnlyLabel = screen.getByText('Somente Gerente');
    expect(
      managerOnlyLabel.compareDocumentPosition(leadsLink!) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
  });

  describe('"Reservas a resolver" (M23-S14)', () => {
    function renderSidebar(role: 'STAFF' | 'MANAGER') {
      return render(
        <Sidebar
          tenantName="Lavacar BH"
          tenantSlug="lavacar-bh"
          userName="Ana Pereira"
          role={role}
          leadFormEnabled={false}
          lockedFeatures={[]}
        />,
      );
    }

    it('shows the item right below "Agenda" for a MANAGER, with the open count', () => {
      renderSidebar(MANAGER);

      const links = screen.getAllByRole('link').map((a) => a.textContent);
      expect(links.indexOf('Agenda') + 1).toBe(
        links.findIndex((t) => t?.startsWith('Reservas a resolver')),
      );
      expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).toHaveAttribute(
        'href',
        '/dashboard/scheduling-exceptions',
      );
      expect(screen.getByTestId('scheduling-exceptions-badge')).toHaveTextContent('3');
    });

    it('shows no badge when nothing is open', () => {
      openCount.value = 0;
      renderSidebar(MANAGER);

      expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).toBeInTheDocument();
      expect(screen.queryByTestId('scheduling-exceptions-badge')).not.toBeInTheDocument();
    });

    it('does not show the item to a STAFF user, and never mounts the count query for them', () => {
      renderSidebar(STAFF);

      expect(screen.queryByTestId('sidebar-nav-scheduling-exceptions')).not.toBeInTheDocument();
      expect(screen.queryByText('Reservas a resolver')).not.toBeInTheDocument();
      expect(countQuery).not.toHaveBeenCalled();
    });

    it('marks the item active on its own routes', () => {
      vi.mocked(usePathname).mockReturnValue('/dashboard/scheduling-exceptions');
      renderSidebar(MANAGER);

      expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).toHaveClass('bg-blue-600');
      expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).toHaveAttribute(
        'aria-current',
        'page',
      );
    });
  });
});

describe('Sidebar — locked items (UC-125)', () => {
  function renderLocked(
    role: 'STAFF' | 'MANAGER',
    lockedFeatures: readonly ('HOTSITE' | 'BOOKING' | 'LOYALTY' | 'CHATBOT' | 'LEAD_FORM')[],
    leadFormEnabled = false,
  ) {
    return render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana Pereira"
        role={role}
        leadFormEnabled={leadFormEnabled}
        lockedFeatures={lockedFeatures}
      />,
    );
  }

  it('shows a locked feature as a padlocked item that keeps its real href, never hidden', () => {
    renderLocked(MANAGER, ['LOYALTY']);

    const item = screen.getByRole('link', { name: /Fidelidade/ });
    expect(item).toHaveAttribute('href', '/dashboard/loyalty');
    expect(item).toHaveAttribute('data-locked', 'true');
    // The label keeps the colour of any inactive item; only the icon is dimmed.
    expect(item).not.toHaveClass('opacity-60');
    expect(screen.getAllByTestId('nav-lock')).toHaveLength(1);
  });

  it('draws no padlock when nothing is locked (a failed lookup fails open)', () => {
    renderLocked(MANAGER, []);

    expect(screen.queryByTestId('nav-lock')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fidelidade' })).not.toHaveAttribute('data-locked');
  });

  it('locks the same items for STAFF, who see the padlock too', () => {
    renderLocked(STAFF, ['LOYALTY']);

    expect(screen.getByRole('link', { name: /Fidelidade/ })).toHaveAttribute('data-locked', 'true');
  });

  it('locks the manager-only items by their feature and mounts no count query for a locked BOOKING', () => {
    renderLocked(MANAGER, ['BOOKING']);

    expect(screen.getByTestId('sidebar-nav-resources')).toHaveAttribute('data-locked', 'true');
    expect(screen.getByTestId('sidebar-nav-scheduling-exceptions')).toHaveAttribute(
      'data-locked',
      'true',
    );
    expect(screen.queryByTestId('scheduling-exceptions-badge')).not.toBeInTheDocument();
    expect(countQuery).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Equipe/ })).not.toHaveAttribute('data-locked');
  });

  describe('Leads has three states', () => {
    it('shows it normally when entitled and enabled', () => {
      renderLocked(MANAGER, [], true);

      expect(screen.getByTestId('sidebar-nav-leads')).not.toHaveAttribute('data-locked');
    });

    it('hides it when entitled but not enabled by the manager (as before billing)', () => {
      renderLocked(MANAGER, [], false);

      expect(screen.queryByTestId('sidebar-nav-leads')).not.toBeInTheDocument();
    });

    it.each([MANAGER, STAFF])('shows it locked for %s when the tenant is not entitled', (role) => {
      renderLocked(role, ['LEAD_FORM'], false);

      const leads = screen.getByTestId('sidebar-nav-leads');
      expect(leads).toHaveAttribute('href', '/dashboard/leads');
      expect(leads).toHaveAttribute('data-locked', 'true');
    });
  });
});

describe('Sidebar and unsaved edits', () => {
  // On a page that is none of the nav items: a click on the page's own path is never asked.
  beforeEach(() => {
    vi.mocked(usePathname).mockReturnValue('/dashboard');
  });

  function renderManagerSidebar(interceptor: (href: string) => boolean) {
    return renderUnderNavigationGuard(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana"
        role={MANAGER}
        leadFormEnabled
        lockedFeatures={[]}
      />,
      interceptor,
    );
  }

  it('asks the page about every navigation item and cancels the click when it took it over', () => {
    const interceptor = vi.fn<(href: string) => boolean>(() => true);
    const { container } = renderManagerSidebar(interceptor);
    const items = Array.from(container.querySelectorAll<HTMLAnchorElement>('nav a'));

    // main items, the scheduling-exceptions item and the manager section
    expect(items.length).toBeGreaterThanOrEqual(9);
    for (const item of items) {
      expect(fireEvent.click(item)).toBe(false);
    }
    expect(interceptor.mock.calls.map(([href]) => href)).toEqual(
      items.map((item) => item.getAttribute('href')),
    );
  });

  it('navigates at once when the page holds nothing to lose', () => {
    const { container } = renderManagerSidebar(() => false);
    for (const item of container.querySelectorAll<HTMLAnchorElement>('nav a')) {
      expect(fireEvent.click(item)).toBe(true);
    }
  });

  it('leaves the sign-out link a plain anchor the guard never sees (the browser prompts instead)', () => {
    const interceptor = vi.fn<(href: string) => boolean>(() => true);
    renderManagerSidebar(interceptor);
    const signOut = screen.getByTitle('Sair');
    expect(fireEvent.click(signOut)).toBe(true);
    expect(interceptor).not.toHaveBeenCalled();
  });
});

describe('Sidebar for a suspended tenant (UC-121)', () => {
  const renderSuspended = (): void => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana Pereira"
        role={MANAGER}
        leadFormEnabled
        lockedFeatures={[]}
        operational={false}
      />,
    );
  };

  it('keeps the subscription page a link and disables every other entry', () => {
    renderSuspended();

    expect(screen.getByRole('link', { name: /Assinatura/ })).toHaveAttribute(
      'href',
      '/dashboard/billing',
    );
    expect(screen.getByRole('link', { name: /Assinatura/ })).not.toHaveAttribute('aria-disabled');
    for (const name of [
      'Agenda',
      'Reservas a resolver',
      'Horários',
      'Serviços',
      'Fidelidade',
      'Leads',
      'Recursos',
      'Equipe',
      'Configurações',
      'Hotsite',
    ]) {
      const item = screen.getByText(name);
      expect(item, name).toHaveAttribute('aria-disabled', 'true');
      expect(item, name).not.toHaveAttribute('href');
    }
  });

  it('asks the backend for no open count while the "Reservas a resolver" item is disabled', () => {
    renderSuspended();

    expect(countQuery).not.toHaveBeenCalled();
    expect(screen.queryByTestId('scheduling-exceptions-badge')).not.toBeInTheDocument();
  });

  it('never marks a disabled entry as the active page', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/bookings');
    renderSuspended();

    expect(screen.getByText('Agenda')).not.toHaveClass('bg-blue-600');
    expect(screen.getByText('Agenda')).not.toHaveAttribute('aria-current');
  });

  // The access answer of a suspended tenant lists no feature, so the dashboard reads every one as
  // not held: the entries are disabled, and must not also claim the feature was never contracted.
  it('draws no padlock on a disabled entry, although every feature reads as not held', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana Pereira"
        role={MANAGER}
        leadFormEnabled
        lockedFeatures={['HOTSITE', 'BOOKING', 'LOYALTY', 'CHATBOT', 'LEAD_FORM']}
        operational={false}
      />,
    );

    expect(screen.queryByTestId('nav-lock')).not.toBeInTheDocument();
    expect(screen.getByText('Agenda')).toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps every entry a link for an operational tenant', () => {
    render(
      <Sidebar
        tenantName="Lavacar BH"
        tenantSlug="lavacar-bh"
        userName="Ana Pereira"
        role={MANAGER}
        leadFormEnabled
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByRole('link', { name: /Agenda/ })).toHaveAttribute('href');
    expect(screen.getByRole('link', { name: /Equipe/ })).not.toHaveAttribute('aria-disabled');
    expect(countQuery).toHaveBeenCalled();
  });
});

describe('Sidebar: "Somente Ikaro" (M26-S42)', () => {
  const renderAs = (role: 'STAFF' | 'MANAGER', isPlatformOwner: boolean) =>
    render(
      <Sidebar
        tenantName="Ikaro"
        tenantSlug="ikaro"
        userName="Marina Costa"
        role={role}
        leadFormEnabled={false}
        lockedFeatures={[]}
        isPlatformOwner={isPlatformOwner}
      />,
    );

  it('shows the label, then Contas and Preços, below the manager section for the owner', () => {
    renderAs(MANAGER, true);

    const label = screen.getByTestId('sidebar-platform-label');
    expect(label).toHaveTextContent('Somente Ikaro');
    expect(screen.getByTestId('sidebar-nav-platform-accounts')).toHaveAttribute(
      'href',
      '/dashboard/platform/accounts',
    );
    expect(screen.getByTestId('sidebar-nav-platform-prices')).toHaveAttribute(
      'href',
      '/dashboard/platform/prices',
    );
    expect(
      screen.getByText('Somente Gerente').compareDocumentPosition(label) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    ['a manager of another tenant', MANAGER, false],
    ['staff', STAFF, false],
    ['staff even when told the tenant is the owner', STAFF, true],
  ] as const)('NEGATIVE: shows nothing for %s', (_who, role, isPlatformOwner) => {
    renderAs(role, isPlatformOwner);

    expect(screen.queryByTestId('sidebar-platform-label')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-nav-platform-accounts')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-nav-platform-prices')).not.toBeInTheDocument();
  });
});
