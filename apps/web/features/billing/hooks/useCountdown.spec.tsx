// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCountdown } from './useCountdown';

describe('useCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts at zero', () => {
    const { result } = renderHook(() => useCountdown());

    expect(result.current.seconds).toBe(0);
  });

  it('counts down one second at a time and stops at zero', () => {
    const { result } = renderHook(() => useCountdown());

    act(() => result.current.start(3));
    expect(result.current.seconds).toBe(3);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.seconds).toBe(2);

    for (let second = 0; second < 5; second += 1) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    expect(result.current.seconds).toBe(0);
  });

  it('restarts from a new value', () => {
    const { result } = renderHook(() => useCountdown());

    act(() => result.current.start(2));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => result.current.start(10));

    expect(result.current.seconds).toBe(10);
  });
});
