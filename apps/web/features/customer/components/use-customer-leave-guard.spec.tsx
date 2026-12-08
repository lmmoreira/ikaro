// @vitest-environment jsdom
import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from './customer-topbar-status-context';
import { useNavigationGuardRegistry } from '@/shared/lib/unsaved-changes/navigation-guard-context';
import { useCustomerLeaveGuard } from './use-customer-leave-guard';

const push = vi.fn();
const router = { push };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <CustomerTopbarStatusProvider>{children}</CustomerTopbarStatusProvider>;
}

describe('useCustomerLeaveGuard', () => {
  it('reads_setOnBackOverride_from_customer_topbar_context', () => {
    const { result } = renderHook(
      () => ({
        guard: useCustomerLeaveGuard(true, '/lavacar/my-account/recurring-schedules'),
        topbar: useCustomerTopbarStatus(),
      }),
      { wrapper },
    );
    expect(result.current.topbar?.onBackOverride).toEqual(expect.any(Function));

    act(() => result.current.topbar?.onBackOverride?.());
    expect(result.current.guard.discardConfirmOpen).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it('wraps_the_handler_so_React_stores_it_not_calls_it', () => {
    const { result } = renderHook(
      () => ({
        guard: useCustomerLeaveGuard(true, '/lavacar/my-account/bookings'),
        topbar: useCustomerTopbarStatus(),
      }),
      { wrapper },
    );
    // Had React called the handler as an updater, the dialog would already be open.
    expect(result.current.guard.discardConfirmOpen).toBe(false);
    expect(result.current.topbar?.onBackOverride).not.toBeNull();
  });

  it('clean_topbar_back_navigates_to_the_leave_href_without_asking', () => {
    push.mockClear();
    const { result } = renderHook(
      () => ({
        guard: useCustomerLeaveGuard(false, '/lavacar/my-account/bookings'),
        topbar: useCustomerTopbarStatus(),
      }),
      { wrapper },
    );
    act(() => result.current.topbar?.onBackOverride?.());
    expect(result.current.guard.discardConfirmOpen).toBe(false);
    expect(push).toHaveBeenCalledWith('/lavacar/my-account/bookings');
  });

  it('clears_the_override_when_the_guard_unmounts', () => {
    function Host(): null {
      useCustomerLeaveGuard(true, '/lavacar/my-account/bookings');
      return null;
    }
    function Probe(): React.JSX.Element {
      const topbar = useCustomerTopbarStatus();
      return <p data-testid="has-override">{String(topbar?.onBackOverride !== null)}</p>;
    }
    function Tree({ mounted }: { mounted: boolean }): React.JSX.Element {
      return (
        <CustomerTopbarStatusProvider>
          {mounted ? <Host /> : null}
          <Probe />
        </CustomerTopbarStatusProvider>
      );
    }
    const { rerender } = render(<Tree mounted />);
    expect(screen.getByTestId('has-override')).toHaveTextContent('true');
    rerender(<Tree mounted={false} />);
    expect(screen.getByTestId('has-override')).toHaveTextContent('false');
  });

  it('works_without_a_topbar_provider', () => {
    const { result } = renderHook(() => useCustomerLeaveGuard(false, '/lavacar/my-account'));
    expect(result.current.discardConfirmOpen).toBe(false);
  });

  it('registers_the_interceptor_and_a_dirty_click_asks', () => {
    const { result } = renderHook(
      () => ({
        guard: useCustomerLeaveGuard(true, '/lavacar/my-account/bookings'),
        registry: useNavigationGuardRegistry(),
      }),
      { wrapper },
    );
    let taken = false;
    act(() => {
      taken = result.current.registry?.intercept('/lavacar/my-account/loyalty') ?? false;
    });
    expect(taken).toBe(true);
    expect(result.current.guard.discardConfirmOpen).toBe(true);

    push.mockClear();
    act(() => result.current.guard.handleConfirmDiscard());
    expect(push).toHaveBeenCalledWith('/lavacar/my-account/loyalty');
  });

  it('a_clean_page_does_not_take_the_click_over (negative guarantee)', () => {
    const { result } = renderHook(
      () => ({
        guard: useCustomerLeaveGuard(false, '/lavacar/my-account/bookings'),
        registry: useNavigationGuardRegistry(),
      }),
      { wrapper },
    );
    expect(result.current.registry?.intercept('/lavacar/my-account/loyalty')).toBe(false);
    expect(result.current.guard.discardConfirmOpen).toBe(false);
  });
});
