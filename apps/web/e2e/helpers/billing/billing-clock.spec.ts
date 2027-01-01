// @tier standard
// @area billing

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  assertCleanClock,
  assertSingleWorker,
  ClockScope,
  DIRTY_CLOCK_MESSAGE,
  isClockScopeActive,
  SINGLE_WORKER_MESSAGE,
  type ClockStep,
  type ClockTransport,
} from './clock-scope';

// Unit specs of the billing clock scope (M26-S35): no browser and no stack, the transport is an
// in-memory clock (precedent: `helpers/booking/slot-seed.spec.ts`). They pin the three guarantees a
// clock-moving E2E test relies on: one worker, a zero offset at its start and at its end, and no
// other way to advance the dev clock than the scope.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

class InMemoryClock implements ClockTransport {
  offset = 0;
  resets = 0;
  // When set, the reset does not take: the backend answers the old offset afterwards.
  failResetWith: Error | null = null;
  stuckOffset: number | null = null;

  async reset(): Promise<void> {
    if (this.failResetWith) throw this.failResetWith;
    this.resets += 1;
    if (this.stuckOffset === null) this.offset = 0;
  }

  async offsetMs(): Promise<number> {
    return this.offset;
  }

  async advance(step: ClockStep): Promise<void> {
    this.offset += (step.days ?? 0) * DAY_MS + (step.hours ?? 0) * HOUR_MS;
  }
}

test.describe('assertSingleWorker', () => {
  test('passes for one worker', () => {
    expect(() => assertSingleWorker(1)).not.toThrow();
  });

  for (const workers of [2, 8, undefined]) {
    test(`throws with the --workers=1 message for ${String(workers)}`, () => {
      expect(() => assertSingleWorker(workers)).toThrow(SINGLE_WORKER_MESSAGE);
      expect(() => assertSingleWorker(workers)).toThrow('--workers=1');
    });
  }
});

test.describe('ClockScope', () => {
  test('open resets the clock first and hands out the only control that advances it', async () => {
    const transport = new InMemoryClock();
    transport.offset = 3 * DAY_MS;
    const scope = new ClockScope(transport);

    const clock = await scope.open(1);
    expect(await clock.offsetMs()).toBe(0);
    expect(transport.resets).toBe(1);

    await clock.advance({ days: 2, hours: 3 });
    expect(await clock.offsetMs()).toBe(2 * DAY_MS + 3 * HOUR_MS);
    await scope.close();
  });

  test('open refuses a parallel run before touching the clock', async () => {
    const transport = new InMemoryClock();
    transport.offset = DAY_MS;

    await expect(new ClockScope(transport).open(4)).rejects.toThrow('--workers=1');
    expect(transport.resets).toBe(0);
    expect(transport.offset).toBe(DAY_MS);
    expect(isClockScopeActive()).toBe(false);
  });

  test('close resets again, checks zero and ends the scope', async () => {
    const transport = new InMemoryClock();
    const scope = new ClockScope(transport);
    const clock = await scope.open(1);
    await clock.advance({ days: 40 });
    expect(isClockScopeActive()).toBe(true);

    await scope.close();

    expect(transport.offset).toBe(0);
    expect(transport.resets).toBe(2);
    expect(isClockScopeActive()).toBe(false);
  });

  test('two consecutive tests each start at zero after the first advanced the clock', async () => {
    const transport = new InMemoryClock();

    const first = new ClockScope(transport);
    await (await first.open(1)).advance({ days: 40 });
    await first.close();

    const second = new ClockScope(transport);
    const clock = await second.open(1);
    expect(await clock.offsetMs()).toBe(0);
    await second.close();
  });

  test('a reset that does not take fails the test, and the scope still ends', async () => {
    const transport = new InMemoryClock();
    const scope = new ClockScope(transport);
    const clock = await scope.open(1);
    await clock.advance({ days: 1 });
    transport.stuckOffset = DAY_MS;

    await expect(scope.close()).rejects.toThrow('still moved');
    expect(isClockScopeActive()).toBe(false);
  });

  test('a reset call that fails fails the test, and the scope still ends', async () => {
    const transport = new InMemoryClock();
    const scope = new ClockScope(transport);
    await scope.open(1);
    transport.failResetWith = new Error('backend unreachable');

    await expect(scope.close()).rejects.toThrow('backend unreachable');
    expect(isClockScopeActive()).toBe(false);
  });
});

test.describe('assertCleanClock', () => {
  test('passes at the real time anywhere', () => {
    expect(() => assertCleanClock(0, false)).not.toThrow();
    expect(() => assertCleanClock(0, true)).not.toThrow();
  });

  test('passes at a moved clock only inside a clock scope', () => {
    expect(() => assertCleanClock(40 * DAY_MS, true)).not.toThrow();
  });

  test('refuses a moved clock outside a clock scope', () => {
    expect(() => assertCleanClock(40 * DAY_MS, false)).toThrow(DIRTY_CLOCK_MESSAGE);
  });
});

// The scan below reads the real e2e tree, which a unit spec normally does not (the lint and the detectors
// do): there is no lint rule for "only the clock scope names this route", so the scan is the guard and it was
// SHOWN TO FAIL before merge (M26-S35): naming the route in another e2e file fails it with that file's path,
// and removing the route from `billing-clock.ts` fails its second assertion. It reads plain text, so it stays
// well inside the unit time limit however many specs the folder grows to.
// The needle is built, not written, so this file never contains it.
const ADVANCE_ROUTE = ['dev', 'clock', 'advance'].join('/');
const E2E_DIR = path.resolve(__dirname, '../..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(full);
    return full.endsWith('.ts') ? [full] : [];
  });
}

test('no e2e file but billing-clock.ts names the dev clock advance route', () => {
  const offenders = sourceFiles(E2E_DIR)
    .filter((file) => path.basename(file) !== 'billing-clock.ts')
    .filter((file) => readFileSync(file, 'utf8').includes(ADVANCE_ROUTE))
    .map((file) => path.relative(E2E_DIR, file));

  expect(offenders, 'only the clock scope may move the dev clock').toEqual([]);
  expect(readFileSync(path.join(E2E_DIR, 'helpers/billing/billing-clock.ts'), 'utf8')).toContain(
    ADVANCE_ROUTE,
  );
});
