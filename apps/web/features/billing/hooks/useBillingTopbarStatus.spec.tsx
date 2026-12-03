// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useBillingTopbarStatus } from './useBillingTopbarStatus';

describe('useBillingTopbarStatus', () => {
  it('pushes the badge on mount and again when it changes', () => {
    const listener = vi.fn();
    const { rerender } = renderHook(({ badge }) => useBillingTopbarStatus(badge, listener), {
      initialProps: { badge: 'ACTIVE' as 'ACTIVE' | 'PAST_DUE' },
    });

    expect(listener).toHaveBeenLastCalledWith('ACTIVE');

    rerender({ badge: 'PAST_DUE' });

    expect(listener).toHaveBeenLastCalledWith('PAST_DUE');
  });

  it('pushes null when the page unmounts, so no badge outlives it', () => {
    const listener = vi.fn();
    const { unmount } = renderHook(() => useBillingTopbarStatus('SUSPENDED', listener));

    unmount();

    expect(listener).toHaveBeenLastCalledWith(null);
  });

  it('pushes null while there is nothing to show', () => {
    const listener = vi.fn();

    renderHook(() => useBillingTopbarStatus(null, listener));

    expect(listener).toHaveBeenCalledWith(null);
  });

  it('does nothing without a listener (no provider around the page)', () => {
    const { unmount } = renderHook(() => useBillingTopbarStatus('ACTIVE', undefined));

    expect(() => unmount()).not.toThrow();
  });
});
