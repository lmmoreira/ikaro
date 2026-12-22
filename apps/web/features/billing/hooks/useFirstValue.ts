import { useState } from 'react';

// The first defined value a page saw, kept for good. A confirmation page chooses its wording BEFORE the
// click so it states what will happen; the refetch that follows the action must not rewrite it under the
// manager's eyes, and a retry after a failure meets the same text.
export function useFirstValue<T>(value: T | undefined): T | undefined {
  const [first, setFirst] = useState(value);
  if (first === undefined && value !== undefined) setFirst(value);
  return first;
}
