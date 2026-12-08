// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useNavigationGuardRegistry } from '@/shared/lib/unsaved-changes/navigation-guard-context';
import { DashboardTopbarStatusProvider, useDashboardTopbarStatus } from './topbar-status-context';
import { useDashboardLeaveGuard } from './use-dashboard-leave-guard';

const push = vi.fn();
const router = { push };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <DashboardTopbarStatusProvider>{children}</DashboardTopbarStatusProvider>;
}

describe('useDashboardLeaveGuard', () => {
  it('registers the dashboard topbar back from the topbar context', () => {
    const { result } = renderHook(
      () => ({
        guard: useDashboardLeaveGuard(true, '/dashboard/resources'),
        topbar: useDashboardTopbarStatus(),
      }),
      { wrapper },
    );
    expect(result.current.topbar?.onBackOverride).toEqual(expect.any(Function));

    act(() => result.current.topbar?.onBackOverride?.());
    expect(result.current.guard.discardConfirmOpen).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it('registers the shell interceptor: a dirty click asks, a clean one does not', () => {
    const { result, rerender } = renderHook(
      ({ isDirty }) => ({
        guard: useDashboardLeaveGuard(isDirty, '/dashboard/resources'),
        registry: useNavigationGuardRegistry(),
      }),
      { wrapper, initialProps: { isDirty: true } },
    );
    act(() => {
      expect(result.current.registry!.intercept('/dashboard/schedule')).toBe(true);
    });
    expect(result.current.guard.discardConfirmOpen).toBe(true);
    act(() => result.current.guard.handleConfirmDiscard());
    expect(push).toHaveBeenCalledWith('/dashboard/schedule');

    rerender({ isDirty: false });
    expect(result.current.registry!.intercept('/dashboard/schedule')).toBe(false);
  });

  it('works without a topbar provider', () => {
    const { result } = renderHook(() => useDashboardLeaveGuard(false, '/dashboard/team'));
    expect(result.current.discardConfirmOpen).toBe(false);
  });
});
