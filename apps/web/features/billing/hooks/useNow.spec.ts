// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNow } from './useNow';

const START = new Date('2026-11-30T15:00:00.000Z');

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  setVisibility('visible');
  vi.useRealTimers();
});

describe('useNow', () => {
  it('starts at the current time', () => {
    const { result } = renderHook(() => useNow());

    expect(result.current.toISOString()).toBe(START.toISOString());
  });

  it('moves on with the clock every minute while the page stays mounted', () => {
    const { result } = renderHook(() => useNow());

    act(() => {
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    });

    expect(result.current.toISOString()).toBe('2026-12-01T15:00:00.000Z');
  });

  // A laptop that slept through midnight: the timer has not fired yet, the tab wakes up visible.
  it('refreshes at once when the tab becomes visible again', () => {
    const { result } = renderHook(() => useNow(10 * 60 * 1000));
    setVisibility('hidden');

    vi.setSystemTime(new Date('2026-12-02T09:00:00.000Z'));
    expect(result.current.toISOString()).toBe(START.toISOString());
    act(() => setVisibility('visible'));

    expect(result.current.toISOString()).toBe('2026-12-02T09:00:00.000Z');
  });

  it('does not refresh when the tab becomes hidden', () => {
    const { result } = renderHook(() => useNow(10 * 60 * 1000));

    vi.setSystemTime(new Date('2026-12-02T09:00:00.000Z'));
    act(() => setVisibility('hidden'));

    expect(result.current.toISOString()).toBe(START.toISOString());
  });

  it('stops its timer and its listener when the page unmounts', () => {
    const removeListener = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderHook(() => useNow());
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });
});
