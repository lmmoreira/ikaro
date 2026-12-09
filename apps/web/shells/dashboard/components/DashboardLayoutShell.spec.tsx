// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DashboardShellContext } from '@/shells/dashboard/model/dashboard-shell-context';
import { useDashboardTopbarStatus } from './topbar-status-context';
import { DashboardLayoutShell } from './DashboardLayoutShell';

vi.mock('@/features/billing/components/FeatureGate', () => ({
  FeatureGate: ({
    feature,
    lockedFeatures,
    children,
  }: {
    readonly feature: string | null;
    readonly lockedFeatures: readonly string[];
    readonly children: React.ReactNode;
  }) => (
    <div
      data-testid="feature-gate"
      data-feature={feature ?? ''}
      data-locked-features={lockedFeatures.join(',')}
    >
      {children}
    </div>
  ),
}));

vi.mock('./DashboardShell', () => ({
  DashboardShell: ({
    tenantName,
    userName,
    role: dashboardRole,
    leadFormEnabled,
    lockedFeatures,
    operational,
    topbarAction,
    children,
  }: {
    readonly tenantName: string;
    readonly userName: string | null;
    readonly role: string;
    readonly leadFormEnabled: boolean;
    readonly lockedFeatures: readonly string[];
    readonly operational: boolean;
    readonly topbarAction: React.ReactNode;
    readonly children: React.ReactNode;
  }) => (
    <div
      data-testid="dashboard-shell"
      data-tenant-name={tenantName}
      data-user-name={userName ?? ''}
      data-role={dashboardRole}
      data-lead-form-enabled={String(leadFormEnabled)}
      data-nav-locked-features={lockedFeatures.join(',')}
      data-operational={String(operational)}
    >
      <div data-testid="topbar-action-slot">{topbarAction}</div>
      {children}
    </div>
  ),
}));

function TopbarBadgeProbe() {
  const status = useDashboardTopbarStatus();
  return <span data-testid="topbar-badge">{status?.topbarBadge?.label ?? 'null'}</span>;
}

const SHELL: DashboardShellContext = {
  tenantName: 'Lavacar BH',
  tenantSlug: 'lavacar-bh',
  tenantId: 'tenant-1',
  userName: 'Ana Pereira',
  role: 'MANAGER',
  locale: 'pt-BR',
  messages: {},
  operational: true,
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

describe('DashboardLayoutShell', () => {
  it('renders children inside the dashboard shell', () => {
    render(
      <DashboardLayoutShell shell={SHELL}>
        <p>Conteúdo da página</p>
      </DashboardLayoutShell>,
    );

    expect(screen.getByText('Conteúdo da página')).toBeInTheDocument();
  });

  it('forwards tenant/user/role fields from shell to DashboardShell', () => {
    render(
      <DashboardLayoutShell shell={SHELL}>
        <p>children</p>
      </DashboardLayoutShell>,
    );

    const dashboardShell = screen.getByTestId('dashboard-shell');
    expect(dashboardShell).toHaveAttribute('data-tenant-name', 'Lavacar BH');
    expect(dashboardShell).toHaveAttribute('data-user-name', 'Ana Pereira');
    expect(dashboardShell).toHaveAttribute('data-role', 'MANAGER');
  });

  it('forwards the operational state of the tenant to DashboardShell', () => {
    render(
      <DashboardLayoutShell shell={{ ...SHELL, operational: false }}>
        <p>children</p>
      </DashboardLayoutShell>,
    );

    expect(screen.getByTestId('dashboard-shell')).toHaveAttribute('data-operational', 'false');
  });

  it('forwards leadFormEnabled from shell to DashboardShell', () => {
    render(
      <DashboardLayoutShell shell={{ ...SHELL, leadFormEnabled: true }}>
        <p>children</p>
      </DashboardLayoutShell>,
    );

    expect(screen.getByTestId('dashboard-shell')).toHaveAttribute('data-lead-form-enabled', 'true');
  });

  it('gates the children on the route feature and forwards the locked features to the nav', () => {
    render(
      <DashboardLayoutShell
        shell={{ ...SHELL, routeFeature: 'BOOKING', lockedFeatures: ['BOOKING'] }}
      >
        <p>children</p>
      </DashboardLayoutShell>,
    );

    const gate = screen.getByTestId('feature-gate');
    expect(gate).toHaveAttribute('data-feature', 'BOOKING');
    expect(gate).toHaveAttribute('data-locked-features', 'BOOKING');
    expect(screen.getByTestId('dashboard-shell')).toHaveAttribute(
      'data-nav-locked-features',
      'BOOKING',
    );
  });

  it('forwards topbarAction into the topbar action slot', () => {
    render(
      <DashboardLayoutShell shell={SHELL} topbarAction={<button>+ Convidar membro</button>}>
        <p>children</p>
      </DashboardLayoutShell>,
    );

    expect(screen.getByTestId('topbar-action-slot')).toHaveTextContent('+ Convidar membro');
  });

  it('drops the topbar action while the route is locked, with the page it belongs to', () => {
    render(
      <DashboardLayoutShell
        shell={{ ...SHELL, routeFeature: 'BOOKING', lockedFeatures: ['BOOKING'] }}
        topbarAction={<button>+ Novo serviço</button>}
      >
        <p>children</p>
      </DashboardLayoutShell>,
    );

    expect(screen.getByTestId('topbar-action-slot')).toBeEmptyDOMElement();
  });

  it('keeps the topbar action when the route feature is entitled', () => {
    render(
      <DashboardLayoutShell
        shell={{ ...SHELL, routeFeature: 'BOOKING', lockedFeatures: ['LOYALTY'] }}
        topbarAction={<button>+ Novo serviço</button>}
      >
        <p>children</p>
      </DashboardLayoutShell>,
    );

    expect(screen.getByTestId('topbar-action-slot')).toHaveTextContent('+ Novo serviço');
  });

  it('seeds the topbar status provider from topbarStatusProps', () => {
    render(
      <DashboardLayoutShell
        shell={SHELL}
        topbarStatusProps={{ initialTopbarBadge: { label: 'Equipe', tone: 'slate' } }}
      >
        <TopbarBadgeProbe />
      </DashboardLayoutShell>,
    );

    expect(screen.getByTestId('topbar-badge')).toHaveTextContent('Equipe');
  });
});
