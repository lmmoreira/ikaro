// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Topbar } from './Topbar';
import { TopbarStatusBadge } from './TopbarStatusBadge';
import { DashboardTopbarStatusProvider, useDashboardTopbarStatus } from './topbar-status-context';

// Namespace-scoped (mirrors real next-intl) — a flat, namespace-blind map previously let two
// different namespaces' same-named key (e.g. servicesT('createPageTitle') vs.
// resourcesT('createPageTitle')) silently collide on one shared mocked value.
const MESSAGES_BY_NAMESPACE: Record<string, Record<string, string>> = {
  common: {
    back: 'Voltar',
  },
  dashboard: {
    'nav.bookings': 'Agenda',
    'nav.schedule': 'Horários',
    'nav.services': 'Serviços',
    'nav.loyalty': 'Fidelidade',
    'nav.schedulingExceptions': 'Reservas a resolver',
    'nav.team': 'Equipe',
    'nav.settings': 'Configurações',
    'nav.hotsite': 'Hotsite',
    'nav.resources': 'Recursos',
    'nav.billing': 'Assinatura',
    'topbar.todayPrefix': 'Hoje,',
    'topbar.defaultTitle': 'Dashboard',
  },
  'dashboard.servicesPage': {
    createPageTitle: 'Criar serviço',
    editPageTitle: 'Editar serviço',
    deactivatePageTitle: 'Desativar serviço',
    statusActive: 'Ativo',
    statusInactive: 'Inativo',
  },
  'dashboard.teamPage': {
    deactivateMemberPageTitle: 'Desativar membro',
    invite: 'Convidar membro',
    roleManager: 'Gerente',
    roleStaff: 'Equipe',
  },
  'dashboard.bookingDetail': {
    title: 'Detalhe do agendamento',
    completeSheetTitle: 'Marcar concluído',
    rescheduleSheetTitle: 'Reagendar',
    statusPending: 'Pendente',
    statusInfoRequested: 'Aguardando info',
    statusApproved: 'Aprovado',
  },
  'dashboard.newBooking': {
    pageTitle: 'Novo agendamento',
  },
  'dashboard.schedulingExceptionsPage': {
    rescheduleTitle: 'Reagendar',
    rescheduleBack: 'Reservas a resolver',
  },
  'dashboard.recurringApproval': {
    pageTitle: 'Pedido de recorrência',
  },
  'dashboard.newRecurring': {
    title: 'Nova reserva recorrente',
  },
  'dashboard.resourcesPage': {
    createPageTitle: 'Novo recurso',
    editPageTitle: 'Editar recurso',
    deactivatePageTitle: 'Desativar recurso',
  },
};

vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string) =>
    MESSAGES_BY_NAMESPACE[namespace]?.[key] ?? key,
  useLocale: () => 'pt-BR',
}));

vi.mock('@/shells/dashboard/utils/format-today', () => ({
  formatTodayLabel: (_locale: string, prefix: string) => `${prefix} 26 de junho de 2026`,
}));

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
}));

import { usePathname } from 'next/navigation';

// A page that owns a status and draws it through the topbar badge, with buttons that change it.
function StatusPage({
  initial,
  next,
  action,
}: {
  readonly initial: string;
  readonly next: string;
  readonly action: string;
}): React.JSX.Element {
  const [label, setLabel] = useState(initial);
  return (
    <div>
      <TopbarStatusBadge label={label} tone="success" />
      <button type="button" onClick={() => setLabel(next)}>
        {action}
      </button>
    </div>
  );
}

function TopbarOnBackSetter({
  onBack,
  backLabel,
  pageTitle,
}: {
  readonly onBack: () => void;
  readonly backLabel: string;
  readonly pageTitle: string;
}): React.JSX.Element {
  const { setOnBackOverride, setBackLabelOverride, setPageTitleOverride } =
    useDashboardTopbarStatus()!;

  useEffect(() => {
    setOnBackOverride(() => onBack);
    setBackLabelOverride(backLabel);
    setPageTitleOverride(pageTitle);
    return () => {
      setOnBackOverride(null);
      setBackLabelOverride(null);
      setPageTitleOverride(null);
    };
  }, [backLabel, onBack, pageTitle, setOnBackOverride, setBackLabelOverride, setPageTitleOverride]);

  return <></>;
}

function TopbarSetter({
  href,
  backLabel,
  pageTitle,
}: {
  readonly href: string;
  readonly backLabel: string;
  readonly pageTitle: string;
}): React.JSX.Element {
  const { setBackHrefOverride, setBackLabelOverride, setPageTitleOverride } =
    useDashboardTopbarStatus()!;

  useEffect(() => {
    setBackHrefOverride(href);
    setBackLabelOverride(backLabel);
    setPageTitleOverride(pageTitle);
    return () => {
      setBackHrefOverride(null);
      setBackLabelOverride(null);
      setPageTitleOverride(null);
    };
  }, [backLabel, href, pageTitle, setBackHrefOverride, setBackLabelOverride, setPageTitleOverride]);

  return <></>;
}

beforeEach(() => {
  vi.mocked(usePathname).mockReturnValue('/dashboard/bookings');
});

describe('Topbar', () => {
  it('has a fixed height equal to the sticky offset sub-headers pin at, so no gap or overlap lets scrolled content show through', () => {
    render(<Topbar tenantName="Lavacar BH" userName="Ana Pereira" />);

    expect(screen.getByRole('banner')).toHaveClass('h-[3.375rem]');
  });

  it('keeps the back link at least 24 px high and the date in the readable muted colour (the browser checks fail both otherwise)', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/scheduling-exceptions/exc-1/reschedule');
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByTestId('topbar-back-button')).toHaveClass('min-h-6');
    const date = screen.getByRole('banner').querySelector('.lg\\:inline');
    expect(date).toHaveClass('text-muted-foreground');
    expect(date).not.toHaveClass('text-gray-900/50');
  });

  it('renders the tenant name on mobile', () => {
    render(<Topbar tenantName="Lavacar BH" userName="Ana Pereira" />);

    expect(screen.getByText('Lavacar BH')).toBeInTheDocument();
  });

  it('renders user initials in the mobile avatar', () => {
    render(<Topbar tenantName="Lavacar BH" userName="Ana Pereira" />);

    expect(screen.getByTestId('topbar-avatar')).toHaveTextContent('AP');
  });

  it('keeps the page title as the level-one heading below lg, visually hidden but not removed', () => {
    render(<Topbar tenantName="Lavacar BH" userName="Ana Pereira" />);

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveClass('sr-only', 'lg:not-sr-only');
    expect(heading).not.toHaveClass('hidden');
  });

  it('shows "?" as initials when userName is null', () => {
    render(<Topbar tenantName="Lavacar BH" userName={null} />);

    expect(screen.getByText('?')).toBeInTheDocument();
  });

  it.each([
    ['a recognised pathname', '/dashboard/bookings', 'Agenda'],
    ['the resources list route', '/dashboard/resources', 'Recursos'],
    ['an unrecognised pathname', '/dashboard/unknown', 'Dashboard'],
  ])('renders the page title matching %s', (_label, pathname, title) => {
    vi.mocked(usePathname).mockReturnValue(pathname);
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title);
  });

  it('titles the "Reservas a resolver" list with no back link (a top-level page)', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/scheduling-exceptions');
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Reservas a resolver');
    expect(screen.queryByTestId('topbar-back-button')).not.toBeInTheDocument();
  });

  it('titles the recurring-schedule approval screen and links back to the Agenda (not the generic section title)', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/bookings/recurring/s-1');
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Pedido de recorrência');
    expect(screen.getByRole('link', { name: 'Agenda' })).toHaveAttribute(
      'href',
      '/dashboard/bookings',
    );
  });

  it("titles the staff new-recurrence page with its own title, not the approval screen's or the Agenda's, and links back to the Agenda", () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/bookings/recurring/new');
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Nova reserva recorrente');
    expect(screen.getByRole('link', { name: 'Agenda' })).toHaveAttribute(
      'href',
      '/dashboard/bookings',
    );
  });

  it('titles the entry reschedule route and links back to the list', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/scheduling-exceptions/exc-1/reschedule');
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByRole('link', { name: 'Reservas a resolver' })).toHaveAttribute(
      'href',
      '/dashboard/scheduling-exceptions',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Reagendar');
  });

  it.each([
    ['the resource creation route', '/dashboard/resources/new', 'Voltar', 'Novo recurso'],
    [
      'the resource edit route (bare /:id)',
      '/dashboard/resources/res-1',
      'Recursos',
      'Editar recurso',
    ],
    [
      'the resource deactivate route',
      '/dashboard/resources/res-1/deactivate',
      'Recursos',
      'Desativar recurso',
    ],
  ])('renders the correct title and back link on %s', (_label, pathname, backLinkName, title) => {
    vi.mocked(usePathname).mockReturnValue(pathname);
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByRole('link', { name: backLinkName })).toHaveAttribute(
      'href',
      '/dashboard/resources',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title);
  });

  it('renders the create title on the service creation route', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/services/new');
    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <TopbarStatusBadge label="Ativo" tone="success" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute(
      'href',
      '/dashboard/services',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Criar serviço');
    expect(screen.getByText('Ativo')).toBeInTheDocument();
  });

  it('renders the edit title on the service edit route', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/services/svc-1/edit');
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByRole('link', { name: 'Serviços' })).toHaveAttribute(
      'href',
      '/dashboard/services',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Editar serviço');
  });

  it('renders the deactivate title on the service deactivate route', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/services/svc-1/deactivate');
    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <TopbarStatusBadge label="Inativo" tone="slate" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByRole('link', { name: 'Editar serviço' })).toHaveAttribute(
      'href',
      '/dashboard/services/svc-1/edit',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Desativar serviço');
    expect(screen.getByText('Inativo')).toBeInTheDocument();
  });

  it('renders the invite title and back link to the team list on the team invite route', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/team/invite');
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByRole('link', { name: 'Equipe' })).toHaveAttribute('href', '/dashboard/team');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Convidar membro');
  });

  it('renders the staff role badge on the team invite route and keeps it in sync', async () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/team/invite');

    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <StatusPage initial="Equipe" next="Gerente" action="Selecionar Gerente" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByTestId('topbar-status-badge')).toHaveTextContent('Equipe');

    await userEvent.click(screen.getByRole('button', { name: 'Selecionar Gerente' }));

    expect(screen.getByTestId('topbar-status-badge')).toHaveTextContent('Gerente');
  });

  it('renders the deactivate title and back link to the team list on the team deactivate route', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/team/staff-1/deactivate');
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByRole('link', { name: 'Equipe' })).toHaveAttribute('href', '/dashboard/team');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Desativar membro');
  });

  it('renders the staff role badge on the team detail route', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/team/staff-1');
    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <TopbarStatusBadge label="Gerente" tone="slate" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByTestId('topbar-status-badge')).toHaveTextContent('Gerente');
  });

  it('draws whatever badge the page renders on any route: the page owns its lifetime', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/team');
    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <TopbarStatusBadge label="Equipe" tone="slate" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByTestId('topbar-status-badge')).toHaveTextContent('Equipe');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Equipe');
  });

  it('draws no badge while no page renders one', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/services/svc-1/edit');
    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.queryByTestId('topbar-status-badge')).not.toBeInTheDocument();
  });

  it('renders the service status badge on the edit route and keeps it in sync', async () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/services/svc-1/edit');

    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <StatusPage initial="Inativo" next="Ativo" action="Ativar serviço" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByText('Inativo')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Ativar serviço' }));

    expect(screen.getByText('Ativo')).toBeInTheDocument();
  });

  it('shows a back link on booking detail routes', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/bookings/booking-123');
    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <TopbarStatusBadge label="Aguardando info" tone="info" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute(
      'href',
      '/dashboard/bookings',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Detalhe do agendamento');
    expect(screen.getByText('Aguardando info')).toBeInTheDocument();
  });

  it('uses explicit overrides on custom detail pages', async () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/loyalty/c-1');
    render(
      <DashboardTopbarStatusProvider>
        <TopbarSetter href="/dashboard/loyalty" backLabel="Fidelidade" pageTitle="João Silva" />
        <Topbar tenantName="Lavacar BH" userName="Ana" />
      </DashboardTopbarStatusProvider>,
    );

    expect(await screen.findByRole('link', { name: 'Fidelidade' })).toHaveAttribute(
      'href',
      '/dashboard/loyalty',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('João Silva');
  });

  it('renders a button (not a link) and calls onBack when onBackOverride is set', async () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/hotsite');
    const onBack = vi.fn();

    render(
      <DashboardTopbarStatusProvider>
        <TopbarOnBackSetter onBack={onBack} backLabel="Voltar" pageTitle="Configurar: Hero" />
        <Topbar tenantName="Lavacar BH" userName="Ana" />
      </DashboardTopbarStatusProvider>,
    );

    const backButton = await screen.findByTestId('topbar-back-button');
    expect(backButton.tagName).toBe('BUTTON');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Configurar: Hero');

    await userEvent.click(backButton);

    expect(onBack).toHaveBeenCalled();
  });

  it('prefers onBackOverride over backHrefOverride when both are set', async () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/hotsite');
    const onBack = vi.fn();

    render(
      <DashboardTopbarStatusProvider>
        <TopbarSetter href="/dashboard/hotsite" backLabel="Voltar" pageTitle="Layout" />
        <TopbarOnBackSetter onBack={onBack} backLabel="Voltar" pageTitle="Configurar: Hero" />
        <Topbar tenantName="Lavacar BH" userName="Ana" />
      </DashboardTopbarStatusProvider>,
    );

    expect(await screen.findByTestId('topbar-back-button')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Voltar' })).not.toBeInTheDocument();
  });

  it('prefers returnTo for booking routes opened from schedule', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/bookings/booking-123');

    render(
      <DashboardTopbarStatusProvider>
        <TopbarSetter
          href="/dashboard/schedule?weekStart=2026-06-29&date=2026-06-29"
          backLabel="Fidelidade"
          pageTitle="João Silva"
        />
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <TopbarStatusBadge label="Aguardando info" tone="info" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByRole('link', { name: 'Fidelidade' })).toHaveAttribute(
      'href',
      '/dashboard/schedule?weekStart=2026-06-29&date=2026-06-29',
    );
  });

  it.each(['/dashboard/bookings/new', '/dashboard/bookings/new/booking'])(
    'titles the staff new-booking route %s and links back to the agenda, never as a booking id',
    (pathname) => {
      vi.mocked(usePathname).mockReturnValue(pathname);
      render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Novo agendamento');
      expect(screen.getByRole('link', { name: 'Agenda' })).toHaveAttribute(
        'href',
        '/dashboard/bookings',
      );
    },
  );

  it('shows the action title and back link on nested booking routes', () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/bookings/booking-123/complete');
    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <TopbarStatusBadge label="Aprovado" tone="success" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute(
      'href',
      '/dashboard/bookings/booking-123',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Marcar concluído');
    expect(screen.getByText('Aprovado')).toBeInTheDocument();
  });

  it('updates the badge when the page changes its status', async () => {
    vi.mocked(usePathname).mockReturnValue('/dashboard/bookings/booking-123');

    render(
      <DashboardTopbarStatusProvider>
        <Topbar tenantName="Lavacar BH" userName="Ana" />
        <StatusPage initial="Pendente" next="Aprovado" action="Marcar aprovado" />
      </DashboardTopbarStatusProvider>,
    );

    expect(screen.getByText('Pendente')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Marcar aprovado' }));

    expect(screen.getByText('Aprovado')).toBeInTheDocument();
  });

  it('renders first-letter logo mark from tenant name', () => {
    render(<Topbar tenantName="Lavacar BH" userName="Ana" />);

    expect(screen.getByText('L')).toBeInTheDocument();
  });

  describe('billing status badge', () => {
    it.each([
      ['Em teste', 'info', 'bg-tone-blue-tint'],
      ['Ativa', 'success', 'bg-tone-green-tint'],
      ['Em atraso', 'warning', 'bg-tone-orange-tint'],
      ['Suspensa', 'destructive', 'bg-destructive'],
      ['Cancelando', 'neutral', 'bg-muted'],
    ] as const)(
      'shows %s in its tone on the billing page next to the title',
      (label, tone, colourClass) => {
        vi.mocked(usePathname).mockReturnValue('/dashboard/billing');
        render(
          <DashboardTopbarStatusProvider>
            <Topbar tenantName="Lavacar BH" userName="Ana" />
            <TopbarStatusBadge label={label} tone={tone} />
          </DashboardTopbarStatusProvider>,
        );

        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Assinatura');
        expect(screen.getByTestId('topbar-status-badge')).toHaveTextContent(label);
        expect(screen.getByTestId('topbar-status-badge')).toHaveClass(colourClass);
      },
    );
  });

  it('renders a route-specific action when provided', () => {
    render(
      <Topbar
        tenantName="Lavacar BH"
        userName="Ana"
        action={
          // eslint-disable-next-line @next/next/no-html-link-for-pages -- fixture supplies the action node consumed by the presentational component
          <a href="/dashboard/services/new">+ Criar serviço</a>
        }
      />,
    );

    expect(screen.getByRole('link', { name: '+ Criar serviço' })).toHaveAttribute(
      'href',
      '/dashboard/services/new',
    );
  });
});
