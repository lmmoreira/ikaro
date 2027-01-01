// @tier standard
// @area booking

import { expect, test } from '@playwright/test';
import { daySlotCandidates, parseSoonestSlot, soonestSlotCandidates } from './slot-seed';

const HOUR_MS = 60 * 60 * 1000;
const HALF_HOUR_MS = HOUR_MS / 2;
const SUNDAY = 0;
const SATURDAY = 6;
const MONDAY = 1;
const LAST_SATURDAY_START_UTC_MINUTES = 15 * 60 + 30;

function everyHalfHourOfTwoWeeks(): Date[] {
  const start = Date.parse('2026-10-26T00:00:00Z');
  return Array.from({ length: 14 * 48 }, (_, step) => new Date(start + step * HALF_HOUR_MS));
}

function soonest(now: Date, seed = 'seed'): Date {
  return new Date(parseSoonestSlot(seed, { now }));
}

test.describe('parseSoonestSlot', () => {
  test('is at least an hour ahead and under 48 hours away, at every half hour of every weekday', () => {
    for (const now of everyHalfHourOfTwoWeeks()) {
      const hoursAway = (soonest(now).getTime() - now.getTime()) / HOUR_MS;

      expect(hoursAway, `from ${now.toISOString()}`).toBeGreaterThanOrEqual(1);
      expect(hoursAway, `from ${now.toISOString()}`).toBeLessThan(48);
    }
  });

  test('never starts on a Sunday, and on a Saturday only while the tenant is open', () => {
    for (const now of everyHalfHourOfTwoWeeks()) {
      const slot = soonest(now);
      const minutes = slot.getUTCHours() * 60 + slot.getUTCMinutes();

      expect(slot.getUTCDay(), `from ${now.toISOString()}`).not.toBe(SUNDAY);
      if (slot.getUTCDay() === SATURDAY) {
        expect(minutes, `from ${now.toISOString()}`).toBeLessThanOrEqual(
          LAST_SATURDAY_START_UTC_MINUTES,
        );
      }
    }
  });

  test('moves from a Friday evening to Saturday morning, where the next weekday would be Monday', () => {
    expect(soonest(new Date('2026-10-30T19:00:00Z')).getUTCDay()).toBe(SATURDAY);
  });

  test('moves from a Saturday evening to the first Monday slots, which are inside the window', () => {
    const now = new Date('2026-10-31T20:00:00Z');

    const slot = soonest(now);

    expect(slot.getUTCDay()).toBe(MONDAY);
    expect(slot.getTime() - now.getTime()).toBeLessThanOrEqual(47 * HOUR_MS);
  });

  test('throws instead of returning a start outside the window it was asked for', () => {
    const now = new Date('2026-10-31T20:00:00Z');

    expect(() => parseSoonestSlot('seed', { now, withinHours: 2 })).toThrow(/no open slot/);
  });

  // A fixture retries a 409 with a new seed; if every seed lands on one slot the retry is a no-op.
  // Late in the UTC afternoon only one slot is left today, which used to collapse the whole retry space.
  test('leaves a retry loop room at every half hour of a weekday: several distinct slots, never a single one', () => {
    // a Saturday afternoon genuinely has only a couple of open slots in the window, so weekends are skipped
    const weekdays = everyHalfHourOfTwoWeeks().filter(
      (at) => at.getUTCDay() !== SATURDAY && at.getUTCDay() !== SUNDAY,
    );
    for (const now of weekdays) {
      const slots = new Set(
        Array.from({ length: 40 }, (_, index) => {
          try {
            return parseSoonestSlot(`retry-${index}`, { now });
          } catch {
            return 'none';
          }
        }),
      );
      slots.delete('none');

      // a stretch with no open slot in the window at all is allowed to throw (see below); anything else
      // must offer at least three distinct starts
      if (slots.size > 0) {
        expect(slots.size, `from ${now.toISOString()}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  test('the same seed picks the same slot, and different seeds spread over the open slots', () => {
    const now = new Date('2026-10-27T00:00:00Z');

    expect(parseSoonestSlot('a', { now })).toBe(parseSoonestSlot('a', { now }));
    const slots = new Set(
      Array.from({ length: 40 }, (_, index) => parseSoonestSlot(`seed-${index}`, { now })),
    );
    expect(slots.size).toBeGreaterThan(3);
  });
});

test.describe('daySlotCandidates', () => {
  test('lists the twelve open starts of one weekday, each exactly once, whatever the seed', () => {
    for (const seed of ['a', 'b', 'a-much-longer-seed@example.com']) {
      const candidates = daySlotCandidates(9, seed);
      const days = new Set(candidates.map((slot) => slot.slice(0, 10)));

      expect(candidates).toHaveLength(12);
      expect(new Set(candidates).size).toBe(12);
      expect(days.size).toBe(1);
    }
  });

  test('starts at the slot the seed picks, so different callers do not all try the same one first', () => {
    const firsts = new Set(
      Array.from({ length: 40 }, (_, index) => daySlotCandidates(9, `seed-${index}`)[0]),
    );

    expect(firsts.size).toBeGreaterThan(3);
  });

  test('moves to a later weekday for a later offset', () => {
    expect(
      daySlotCandidates(10, 'seed')[0]!.slice(0, 10) >
        daySlotCandidates(9, 'seed')[0]!.slice(0, 10),
    ).toBe(true);
  });
});

test.describe('soonestSlotCandidates', () => {
  test('lists every open slot of the window exactly once, starting at the one the seed picks', () => {
    const now = new Date('2026-10-27T00:00:00Z');
    const candidates = soonestSlotCandidates('seed', { now });

    expect(new Set(candidates).size).toBe(candidates.length);
    expect(candidates[0]).toBe(parseSoonestSlot('seed', { now }));
    expect(candidates.length).toBeGreaterThan(12);
  });

  test('throws when the window has no open slot, like parseSoonestSlot', () => {
    const now = new Date('2026-10-31T17:00:00Z');

    expect(() => soonestSlotCandidates('seed', { now, withinHours: 2 })).toThrow(/no open slot/);
  });
});
