// @tier standard
// @area billing

import { expect, test } from '@playwright/test';
import { daysUntilLocalDate, localDateAt, localDateOfInstant } from './billing-dates';

const SAO_PAULO = 'America/Sao_Paulo';
const NEW_YORK = 'America/New_York';

// Unit specs of the clock recipes' date arithmetic (M26-S35): the recipes advance the dev clock by
// whole calendar days computed in the tenant's timezone, never in the runner's.

test.describe('localDateAt', () => {
  test('is the calendar day in the zone, not in UTC', () => {
    // 02:30 UTC on the 12th is still the 11th in São Paulo (UTC-3) and in New York (UTC-5).
    const instant = Date.parse('2026-12-12T02:30:00Z');
    expect(localDateAt(instant, 'UTC')).toBe('2026-12-12');
    expect(localDateAt(instant, SAO_PAULO)).toBe('2026-12-11');
    expect(localDateAt(instant, NEW_YORK)).toBe('2026-12-11');
  });

  test('crosses the day boundary at local midnight', () => {
    expect(localDateAt(Date.parse('2026-12-12T02:59:59Z'), SAO_PAULO)).toBe('2026-12-11');
    expect(localDateAt(Date.parse('2026-12-12T03:00:00Z'), SAO_PAULO)).toBe('2026-12-12');
  });
});

test.describe('daysUntilLocalDate', () => {
  const now = Date.parse('2026-12-11T14:00:00Z');

  test('is zero for today, positive ahead and negative behind', () => {
    expect(daysUntilLocalDate('2026-12-11', now, SAO_PAULO)).toBe(0);
    expect(daysUntilLocalDate('2026-12-15', now, SAO_PAULO)).toBe(4);
    expect(daysUntilLocalDate('2026-12-09', now, SAO_PAULO)).toBe(-2);
  });

  test('counts across a month and a year edge', () => {
    expect(daysUntilLocalDate('2027-01-25', now, SAO_PAULO)).toBe(45);
  });

  test('uses the tenant zone: at 01:00 UTC the São Paulo day is still the previous one', () => {
    const lateNight = Date.parse('2026-12-12T01:00:00Z');
    expect(daysUntilLocalDate('2026-12-12', lateNight, SAO_PAULO)).toBe(1);
    expect(daysUntilLocalDate('2026-12-12', lateNight, 'UTC')).toBe(0);
  });
});

test.describe('localDateOfInstant', () => {
  test('reads the trial end as the local midnight it is', () => {
    expect(localDateOfInstant('2026-12-25T03:00:00.000Z', SAO_PAULO)).toBe('2026-12-25');
  });
});
