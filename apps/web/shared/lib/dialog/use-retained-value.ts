import { useState } from 'react';

// A modal that closes with an exit animation stays mounted for its length. A parent that clears the
// item the modal was showing (a removal target, a previewed version) in the same update would empty
// the modal while it is still leaving, so the last item is kept until the next one arrives. It is
// state adjusted during render (React's documented way to derive state from a prop), not an effect.
export function useRetainedValue<T>(value: T | null): T | null {
  const [retained, setRetained] = useState<T | null>(value);
  if (value !== null && value !== retained) setRetained(value);
  return value ?? retained;
}
