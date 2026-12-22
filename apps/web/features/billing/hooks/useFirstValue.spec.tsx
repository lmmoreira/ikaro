// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useFirstValue } from './useFirstValue';

describe('useFirstValue', () => {
  it('is undefined until a value arrives', () => {
    const { result } = renderHook(({ value }) => useFirstValue(value), {
      initialProps: { value: undefined as string | undefined },
    });

    expect(result.current).toBeUndefined();
  });

  it('keeps the first value for good when later ones differ', () => {
    const { result, rerender } = renderHook(({ value }) => useFirstValue(value), {
      initialProps: { value: undefined as string | undefined },
    });

    rerender({ value: 'first' });
    rerender({ value: 'second' });
    rerender({ value: undefined });

    expect(result.current).toBe('first');
  });
});
