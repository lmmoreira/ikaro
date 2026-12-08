// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useNavigationGuardRegistry } from '@/shared/lib/unsaved-changes/navigation-guard-context';
import { DashboardTopbarStatusProvider, useDashboardTopbarStatus } from './topbar-status-context';
import { useDashboardNavigationGuard } from './use-dashboard-navigation-guard';

const push = vi.fn();
const router = { push };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <DashboardTopbarStatusProvider>{children}</DashboardTopbarStatusProvider>;
}

function renderGuard(isDirty: boolean) {
  return renderHook(
    () => ({
      guard: useDashboardNavigationGuard(isDirty),
      registry: useNavigationGuardRegistry(),
      topbar: useDashboardTopbarStatus(),
    }),
    { wrapper },
  );
}

describe('useDashboardNavigationGuard', () => {
  beforeEach(() => push.mockClear());

  it('asks on a dirty shell click and goes to the clicked item on confirm', () => {
    const { result } = renderGuard(true);
    let taken = false;
    act(() => {
      taken = result.current.registry!.intercept('/dashboard/team');
    });
    expect(taken).toBe(true);
    expect(result.current.guard.discardConfirmOpen).toBe(true);

    act(() => result.current.guard.handleConfirmDiscard());
    expect(push).toHaveBeenCalledWith('/dashboard/team');
  });

  it('lets a clean page navigate', () => {
    const { result } = renderGuard(false);
    expect(result.current.registry!.intercept('/dashboard/team')).toBe(false);
    expect(result.current.guard.discardConfirmOpen).toBe(false);
  });

  it('never registers a topbar back override, so a top-level page grows no back arrow', () => {
    const { result } = renderGuard(true);
    expect(result.current.topbar?.onBackOverride).toBeNull();
  });

  it('works without a dashboard provider', () => {
    const { result } = renderHook(() => useDashboardNavigationGuard(true));
    expect(result.current.discardConfirmOpen).toBe(false);
  });
});
