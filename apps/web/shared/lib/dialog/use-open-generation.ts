import { useState } from 'react';

// A count that goes up each time `open` turns true. Used in a `key`, it gives a form a fresh state
// for every opening without remounting it when it closes, which would cut its exit animation short
// (a key that contains `open` swaps in a new, closed instance at the moment of closing).
export function useOpenGeneration(open: boolean): number {
  const [state, setState] = useState({ open, generation: 0 });
  if (open !== state.open) {
    setState({ open, generation: state.generation + (open ? 1 : 0) });
  }
  return state.generation;
}
