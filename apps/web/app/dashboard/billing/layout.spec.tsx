// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardShellContext } from '@/shells/dashboard/model/dashboard-shell-context';
import BillingLayout from './layout';

const loadDashboardShellContext = vi.hoisted(() => vi.fn());
vi.mock('@/shells/dashboard/model/dashboard-shell-context', () => ({ loadDashboardShellContext }));
vi.mock('@/features/auth/get-access-token', () => ({ getAccessToken: async () => 'token' }));
vi.mock('@/features/auth/decode-jwt', () => ({
  decodeJwtPayload: () => ({ role: 'MANAGER', tenantId: 't-1' }),
}));
vi.mock('@/shells/dashboard/components/DashboardSectionShell', () => ({
  DashboardSectionShell: ({
    shell,
    children,
  }: {
    shell: DashboardShellContext;
    children: React.ReactNode;
  }) => (
    <div data-testid="shell" data-operational={String(shell.operational)}>
      {children}
    </div>
  ),
}));

const shell = { operational: true, role: 'MANAGER' } as DashboardShellContext;

beforeEach(() => {
  vi.clearAllMocks();
  loadDashboardShellContext.mockResolvedValue(shell);
});

describe('BillingLayout', () => {
  it('loads the shell context with the caller token and renders the page inside the shell', async () => {
    render(await BillingLayout({ children: <p>page</p> }));

    expect(loadDashboardShellContext).toHaveBeenCalledWith('token', {
      role: 'MANAGER',
      tenantId: 't-1',
    });
    expect(screen.getByTestId('shell')).toHaveTextContent('page');
  });

  // A suspended manager gets a context here (the loader's redirect helper lets the manager through
  // on the billing page) and the shell renders for them: the layout adds no branch of its own.
  it('renders the shell for a suspended manager too', async () => {
    loadDashboardShellContext.mockResolvedValue({ ...shell, operational: false });

    render(await BillingLayout({ children: <p>page</p> }));

    expect(screen.getByTestId('shell')).toHaveAttribute('data-operational', 'false');
  });

  it('lets the loader redirect decide: its redirect is not swallowed', async () => {
    loadDashboardShellContext.mockRejectedValue(new Error('NEXT_REDIRECT'));

    await expect(BillingLayout({ children: <p>page</p> })).rejects.toThrow('NEXT_REDIRECT');
  });
});
