// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useOpenGeneration } from './use-open-generation';

describe('useOpenGeneration', () => {
  it('starts at 0, open or not', () => {
    expect(renderHook(() => useOpenGeneration(false)).result.current).toBe(0);
    expect(renderHook(() => useOpenGeneration(true)).result.current).toBe(0);
  });

  it('goes up each time it opens and stays the same when it closes', () => {
    const { result, rerender } = renderHook(({ open }) => useOpenGeneration(open), {
      initialProps: { open: false },
    });
    rerender({ open: true });
    expect(result.current).toBe(1);
    rerender({ open: false });
    expect(result.current).toBe(1);
    rerender({ open: true });
    expect(result.current).toBe(2);
  });

  it('does not change while it re-renders in the same state', () => {
    const { result, rerender } = renderHook(({ open }) => useOpenGeneration(open), {
      initialProps: { open: true },
    });
    rerender({ open: true });
    expect(result.current).toBe(0);
  });
});
