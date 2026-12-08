// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  NavigationGuardProvider,
  useNavigationGuardRegistry,
  useRegisterNavigationInterceptor,
} from './navigation-guard-context';

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <NavigationGuardProvider>{children}</NavigationGuardProvider>;
}

describe('NavigationGuardProvider', () => {
  it('has no registry outside the provider, so nothing is intercepted', () => {
    const { result } = renderHook(() => useNavigationGuardRegistry());
    expect(result.current).toBeNull();
  });

  it('asks the registered interceptor and reports whether it took the navigation over', () => {
    const { result } = renderHook(() => useNavigationGuardRegistry(), { wrapper });
    expect(result.current!.intercept('/dashboard/team')).toBe(false);

    const interceptor = vi.fn(() => true);
    result.current!.register(interceptor);
    expect(result.current!.intercept('/dashboard/team')).toBe(true);
    expect(interceptor).toHaveBeenCalledWith('/dashboard/team');
  });

  it('clears the slot when the page unregisters', () => {
    const { result } = renderHook(() => useNavigationGuardRegistry(), { wrapper });
    const unregister = result.current!.register(() => true);
    unregister();
    expect(result.current!.intercept('/dashboard/team')).toBe(false);
  });

  it('lets a stale unregister leave a newer registration alone', () => {
    const { result } = renderHook(() => useNavigationGuardRegistry(), { wrapper });
    const unregisterOld = result.current!.register(() => false);
    result.current!.register(() => true);
    unregisterOld();
    expect(result.current!.intercept('/dashboard/team')).toBe(true);
  });

  it('keeps one registry for the provider lifetime, so a consumer is never re-rendered by it', () => {
    const { result, rerender } = renderHook(() => useNavigationGuardRegistry(), { wrapper });
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});

describe('useRegisterNavigationInterceptor', () => {
  it('registers once and always calls the latest interceptor', () => {
    const first = vi.fn(() => false);
    const second = vi.fn(() => true);
    const { result, rerender, unmount } = renderHook(
      ({ interceptor }) => {
        useRegisterNavigationInterceptor(interceptor);
        return useNavigationGuardRegistry();
      },
      { wrapper, initialProps: { interceptor: first } },
    );
    expect(result.current!.intercept('/a')).toBe(false);
    expect(first).toHaveBeenCalledWith('/a');

    rerender({ interceptor: second });
    expect(result.current!.intercept('/b')).toBe(true);
    expect(second).toHaveBeenCalledWith('/b');
    expect(first).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('unregisters on unmount', () => {
    const interceptor = vi.fn(() => true);
    const registry: { current: ReturnType<typeof useNavigationGuardRegistry> } = { current: null };
    const { unmount } = renderHook(
      () => {
        useRegisterNavigationInterceptor(interceptor);
        registry.current = useNavigationGuardRegistry();
      },
      { wrapper },
    );
    expect(registry.current!.intercept('/a')).toBe(true);
    unmount();
    expect(registry.current!.intercept('/a')).toBe(false);
  });

  it('does nothing outside the provider', () => {
    expect(() => renderHook(() => useRegisterNavigationInterceptor(() => true))).not.toThrow();
  });
});
