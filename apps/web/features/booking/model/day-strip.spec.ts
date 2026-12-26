import { describe, expect, it } from 'vitest';
import type { DaySummary } from '@ikaro/types';
import { isMonthStart } from './day-strip';

const DAYS: DaySummary[] = [
  { date: '2026-06-30', available: true, slotCount: 2 },
  { date: '2026-07-01', available: true, slotCount: 2 },
  { date: '2026-07-02', available: true, slotCount: 2 },
];

describe('isMonthStart', () => {
  it('is true for the first day of the strip and for the first day of each new month', () => {
    expect(isMonthStart(DAYS, 0)).toBe(true);
    expect(isMonthStart(DAYS, 1)).toBe(true);
  });

  it('is false for a day in the same month as the one before it', () => {
    expect(isMonthStart(DAYS, 2)).toBe(false);
  });
});
