// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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

  it('works without a topbar provider', () => {
    const { result } = renderHook(() => useDashboardLeaveGuard(false, '/dashboard/team'));
    expect(result.current.discardConfirmOpen).toBe(false);
  });
});
