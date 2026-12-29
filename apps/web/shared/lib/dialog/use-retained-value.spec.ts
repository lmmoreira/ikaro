// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRetainedValue } from './use-retained-value';

describe('useRetainedValue', () => {
  it('returns the value while there is one', () => {
    const { result } = renderHook(({ value }) => useRetainedValue(value), {
      initialProps: { value: 'a' as string | null },
    });
    expect(result.current).toBe('a');
  });

  it('keeps the last value after it is cleared, so a leaving modal still has its content', () => {
    const { result, rerender } = renderHook(({ value }) => useRetainedValue(value), {
      initialProps: { value: 'a' as string | null },
    });
    rerender({ value: null });
    expect(result.current).toBe('a');
  });

  it('switches to the next value when one arrives', () => {
    const { result, rerender } = renderHook(({ value }) => useRetainedValue(value), {
      initialProps: { value: 'a' as string | null },
    });
    rerender({ value: null });
    rerender({ value: 'b' });
    expect(result.current).toBe('b');
  });

  it('is null when there never was a value', () => {
    const { result } = renderHook(() => useRetainedValue<string>(null));
    expect(result.current).toBeNull();
  });
});
