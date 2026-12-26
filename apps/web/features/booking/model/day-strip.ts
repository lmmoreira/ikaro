import type { DaySummary } from '@ikaro/types';

// A marker opens the strip and every month boundary; the comparison is on the ISO string, never a
// Date round-trip, so it cannot shift with the runtime's offset.
export function isMonthStart(days: readonly DaySummary[], index: number): boolean {
  return index === 0 || days[index].date.slice(0, 7) !== days[index - 1].date.slice(0, 7);
}
