// @vitest-environment jsdom
import { type ComponentProps, useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { clearPublicEnv, renderUnderNavigationGuard, stubPublicEnv } from '@/test-utils';
import { resolveDashboardNav } from '@/shells/dashboard/model/dashboard-nav';
import { MoreSheet as MoreSheetView } from './MoreSheet';

// The shell resolves the navigation once and hands it to the sheet; these cases state the facts
// (role, the lead-form switch, the locked features) and let the registry resolve them, as the shell
// does.
type MoreSheetProps = Omit<ComponentProps<typeof MoreSheetView>, 'nav'> & {
  readonly leadFormEnabled: boolean;
  readonly operational?: boolean;
  readonly isPlatformOwner?: boolean;
};

function MoreSheet({
  leadFormEnabled,
  operational,
  isPlatformOwner,
  ...props
}: MoreSheetProps): React.JSX.Element {
  const nav = resolveDashboardNav({
    role: props.role,
    lockedFeatures: props.lockedFeatures,
    toggles: { leadForm: leadFormEnabled },
    operational,
    isPlatformOwner,
  });
  return <MoreSheetView {...props} nav={nav} />;
}

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const map: Record<string, string> = {
      'nav.leads': 'Leads',
      'nav.schedulingExceptions': 'Reservas a resolver',
      'nav.resources': 'Recursos',
      'nav.team': 'Equipe',
      'nav.settings': 'Configurações',
      'nav.hotsite': 'Hotsite',
      'nav.billing': 'Assinatura',
      'nav.managerOnly': 'Somente Gerente',
      'nav.platformOnly': 'Somente Ikaro',
      'nav.platformAccounts': 'Contas',
      'nav.platformPrices': 'Preços',
      'sidebar.signOut': 'Sair',
    };
    return map[key] ?? key;
  },
}));

vi.mock('@/features/booking/hooks/useSchedulingExceptions', () => ({
  useOpenSchedulingExceptionsCount: () => ({ data: 2 }),
}));

const STAFF = 'STAFF' as const;
const MANAGER = 'MANAGER' as const;

describe('MoreSheet', () => {
  it('renders the manager-only nav items for MANAGER when leadFormEnabled is false', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByText('Recursos')).toBeInTheDocument();
    expect(screen.getByText('Equipe')).toBeInTheDocument();
    expect(screen.getByText('Configurações')).toBeInTheDocument();
    expect(screen.getByText('Hotsite')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Assinatura/ })).toHaveAttribute(
      'href',
      '/dashboard/billing',
    );
    expect(screen.queryByText('Leads')).not.toBeInTheDocument();
  });

  it('renders a header-less "Leads" item plus the manager-only section for MANAGER when leadFormEnabled is true', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={true}
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByText('Leads')).toBeInTheDocument();
    expect(screen.getByText('Equipe')).toBeInTheDocument();
    expect(screen.getByText('Somente Gerente')).toBeInTheDocument();
  });

  it('renders only "Leads" for STAFF when leadFormEnabled is true — no manager-only section', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={STAFF}
        leadFormEnabled={true}
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByText('Leads')).toBeInTheDocument();
    expect(screen.queryByText('Recursos')).not.toBeInTheDocument();
    expect(screen.queryByText('Equipe')).not.toBeInTheDocument();
    expect(screen.queryByText('Configurações')).not.toBeInTheDocument();
    expect(screen.queryByText('Hotsite')).not.toBeInTheDocument();
    expect(screen.queryByText('Assinatura')).not.toBeInTheDocument();
    expect(screen.queryByText('Somente Gerente')).not.toBeInTheDocument();
  });

  it('renders nothing but the logout link for STAFF when leadFormEnabled is false', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(screen.queryByText('Leads')).not.toBeInTheDocument();
    expect(screen.queryByText('Somente Gerente')).not.toBeInTheDocument();
    expect(screen.getByText('Sair')).toBeInTheDocument();
  });

  it('renders logout link pointing to the BFF logout route', () => {
    stubPublicEnv({ NEXT_PUBLIC_BFF_URL: 'http://bff:3002/v1' });
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    const logoutLink = screen.getByText('Sair').closest('a');
    expect(logoutLink).toHaveAttribute(
      'href',
      'http://bff:3002/v1/auth/logout?tenantSlug=lavacar-bh',
    );

    clearPublicEnv();
  });

  it('calls onClose when the backdrop is clicked', async () => {
    const onClose = vi.fn();
    render(
      <MoreSheet
        open={true}
        onClose={onClose}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    await userEvent.click(screen.getByTestId('more-sheet-overlay'));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('calls onClose on Escape', async () => {
    const onClose = vi.fn();
    render(
      <MoreSheet
        open={true}
        onClose={onClose}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    await userEvent.keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('calls onClose when a nav item is clicked', async () => {
    const onClose = vi.fn();
    render(
      <MoreSheet
        open={true}
        onClose={onClose}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    await userEvent.click(screen.getByText('Equipe'));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('calls onClose when the "Leads" item is clicked', async () => {
    const onClose = vi.fn();
    render(
      <MoreSheet
        open={true}
        onClose={onClose}
        tenantSlug="lavacar-bh"
        role={STAFF}
        leadFormEnabled={true}
        lockedFeatures={[]}
      />,
    );

    await userEvent.click(screen.getByText('Leads'));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('is not in the document while closed', () => {
    render(
      <MoreSheet
        open={false}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    expect(screen.queryByTestId('more-sheet-panel')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is a modal dialog with an accessible name while open', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'nav.moreSheetTitle' });
    expect(dialog).toBe(screen.getByTestId('more-sheet-panel'));
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('moves focus into the sheet and gives it back to its opener when it closes', async () => {
    function Harness(): React.JSX.Element {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Mais
          </button>
          <MoreSheetView
            open={open}
            onClose={() => setOpen(false)}
            tenantSlug="lavacar-bh"
            role={STAFF}
            nav={resolveDashboardNav({
              role: STAFF,
              lockedFeatures: [],
              toggles: { leadForm: true },
            })}
            lockedFeatures={[]}
          />
        </>
      );
    }
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Mais' });

    await userEvent.click(opener);
    expect(screen.getByTestId('more-sheet-panel').contains(document.activeElement)).toBe(true);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('more-sheet-panel')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('lists "Reservas a resolver" first in the manager section, with the open count', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    const items = screen.getAllByRole('link').map((a) => a.textContent);
    expect(items[0]).toContain('Reservas a resolver');
    expect(screen.getByTestId('more-sheet-scheduling-exceptions')).toHaveAttribute(
      'href',
      '/dashboard/scheduling-exceptions',
    );
    expect(screen.getByTestId('scheduling-exceptions-badge')).toHaveTextContent('2');
  });

  it('does not list "Reservas a resolver" for a STAFF user with the lead form on', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={STAFF}
        leadFormEnabled={true}
        lockedFeatures={[]}
      />,
    );

    expect(screen.queryByText('Reservas a resolver')).not.toBeInTheDocument();
  });

  it('closes the sheet when the item is chosen', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <MoreSheet
        open={true}
        onClose={onClose}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
      />,
    );

    await user.click(screen.getByTestId('more-sheet-scheduling-exceptions'));

    expect(onClose).toHaveBeenCalled();
  });
});

describe('MoreSheet — locked items (UC-125)', () => {
  it('shows Leads locked for STAFF when the tenant is not entitled, keeping its href', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={STAFF}
        leadFormEnabled={false}
        lockedFeatures={['LEAD_FORM']}
      />,
    );

    const leads = screen.getByRole('link', { name: /Leads/ });
    expect(leads).toHaveAttribute('href', '/dashboard/leads');
    expect(leads).toHaveAttribute('data-locked', 'true');
  });

  it('shows Leads normally when entitled and enabled', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={STAFF}
        leadFormEnabled={true}
        lockedFeatures={[]}
      />,
    );

    expect(screen.getByRole('link', { name: 'Leads' })).not.toHaveAttribute('data-locked');
    expect(screen.queryByTestId('nav-lock')).not.toBeInTheDocument();
  });

  it('locks the manager items by their feature, with the padlock', () => {
    render(
      <MoreSheet
        open={true}
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={['BOOKING']}
      />,
    );

    expect(screen.getByRole('link', { name: /Recursos/ })).toHaveAttribute('data-locked', 'true');
    expect(screen.getByTestId('more-sheet-scheduling-exceptions')).toHaveAttribute(
      'data-locked',
      'true',
    );
    expect(screen.getByRole('link', { name: /Equipe/ })).not.toHaveAttribute('data-locked');
  });
});

describe('MoreSheet and unsaved edits', () => {
  function renderSheet(interceptor: (href: string) => boolean, onClose = vi.fn()) {
    stubPublicEnv({ NEXT_PUBLIC_BFF_URL: 'http://bff:3002/v1' });
    renderUnderNavigationGuard(
      <MoreSheet
        open
        onClose={onClose}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled
        lockedFeatures={[]}
      />,
      interceptor,
    );
    return onClose;
  }

  it('asks the page about every item and cancels the click when it took it over', () => {
    const interceptor = vi.fn<(href: string) => boolean>(() => true);
    renderSheet(interceptor);
    const items = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/dashboard/'));

    // Leads, the scheduling-exceptions item and the manager section
    expect(items.length).toBeGreaterThanOrEqual(6);
    for (const item of items) {
      expect(fireEvent.click(item)).toBe(false);
    }
    expect(interceptor.mock.calls.map(([href]) => href)).toEqual(
      items.map((item) => item.getAttribute('href')),
    );
    clearPublicEnv();
  });

  it('closes the sheet on a blocked click, so the page’s dialog is the one in view', () => {
    const onClose = renderSheet(() => true);
    fireEvent.click(screen.getByRole('link', { name: /Equipe/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    clearPublicEnv();
  });

  it('navigates at once when the page holds nothing to lose', () => {
    renderSheet(() => false);
    expect(fireEvent.click(screen.getByRole('link', { name: /Equipe/ }))).toBe(true);
    clearPublicEnv();
  });

  it('leaves the sign-out link a plain anchor the guard never sees (the browser prompts instead)', () => {
    const interceptor = vi.fn<(href: string) => boolean>(() => true);
    renderSheet(interceptor);
    expect(fireEvent.click(screen.getByRole('link', { name: /Sair/ }))).toBe(true);
    expect(interceptor).not.toHaveBeenCalled();
    clearPublicEnv();
  });
});

describe('MoreSheet for a suspended tenant (UC-121)', () => {
  it('keeps the subscription page a link and disables the rest, the Leads item included', () => {
    render(
      <MoreSheet
        open
        onClose={vi.fn()}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled
        lockedFeatures={[]}
        operational={false}
      />,
    );

    expect(screen.getByRole('link', { name: /Assinatura/ })).toHaveAttribute(
      'href',
      '/dashboard/billing',
    );
    for (const name of [
      'Leads',
      'Reservas a resolver',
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

  it('does not close the sheet for a click on a disabled entry', async () => {
    const onClose = vi.fn();
    render(
      <MoreSheet
        open
        onClose={onClose}
        tenantSlug="lavacar-bh"
        role={MANAGER}
        leadFormEnabled={false}
        lockedFeatures={[]}
        operational={false}
      />,
    );

    await userEvent.click(screen.getByText('Equipe'));

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('MoreSheet: "Somente Ikaro" (M26-S42)', () => {
  const renderAs = (role: 'STAFF' | 'MANAGER', isPlatformOwner: boolean) =>
    render(
      <MoreSheet
        open
        onClose={vi.fn()}
        tenantSlug="ikaro"
        role={role}
        leadFormEnabled
        lockedFeatures={[]}
        isPlatformOwner={isPlatformOwner}
      />,
    );

  it('lists Contas and Preços under their own label for the owner', () => {
    renderAs(MANAGER, true);

    expect(screen.getByText('Somente Ikaro')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Contas/ })).toHaveAttribute(
      'href',
      '/dashboard/platform/accounts',
    );
    expect(screen.getByRole('link', { name: /Preços/ })).toHaveAttribute(
      'href',
      '/dashboard/platform/prices',
    );
  });

  it('closes the sheet when one is chosen', async () => {
    const onClose = vi.fn();
    render(
      <MoreSheet
        open
        onClose={onClose}
        tenantSlug="ikaro"
        role={MANAGER}
        leadFormEnabled
        lockedFeatures={[]}
        isPlatformOwner
      />,
    );

    await userEvent.click(screen.getByRole('link', { name: /Contas/ }));

    expect(onClose).toHaveBeenCalled();
  });

  it.each([
    ['a manager of another tenant', MANAGER, false],
    ['staff', STAFF, true],
  ] as const)('NEGATIVE: shows nothing for %s', (_who, role, isPlatformOwner) => {
    renderAs(role, isPlatformOwner);

    expect(screen.queryByText('Somente Ikaro')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Contas/ })).not.toBeInTheDocument();
  });
});
