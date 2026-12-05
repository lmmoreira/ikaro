'use client';

import { useEffect, useState } from 'react';

// The value as it stood `delayMs` after it last changed: a typed search term, a selection being edited.
// The first render returns the value itself, so nothing waits for the first request.
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
