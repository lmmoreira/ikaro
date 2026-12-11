import { test as base } from '@playwright/test';
import { backendCall } from './backend';
import {
  assertCleanClock,
  ClockScope,
  isClockScopeActive,
  type BillingClock,
  type ClockStep,
  type ClockTransport,
} from './clock-scope';

// The dev clock routes (`internal-dev-clock.controller.ts`): local and staging only, behind the
// internal and the platform-admin keys, which `backendCall(…, 'operator')` sends. This file and the
// fixture below are the ONLY place that names them: `billing-clock.spec.ts` fails when another e2e
// file does, so the clock can only be moved through a clock scope.
interface ClockAnswer {
  readonly offsetMs: number;
  readonly instanceId: string;
}

export const backendClock: ClockTransport = {
  async reset() {
    await backendCall<ClockAnswer>('POST', '/internal/dev/clock/reset', 'operator', {});
  },
  async offsetMs() {
    return (await backendCall<ClockAnswer>('GET', '/internal/dev/clock', 'operator')).offsetMs;
  },
  async advance(step: ClockStep) {
    await backendCall<ClockAnswer>('POST', '/internal/dev/clock/advance', 'operator', step);
  },
};

// A spec that moves time imports this as its `test`: `import { clockTest as test } from './helpers/billing'`.
// The fixture runs once per test and per retry, its teardown after a pass, a failure and a timeout.
// (`provide` is Playwright's `use` callback; the name `use` trips the React hooks lint rule.)
export const clockTest = base.extend<{ clock: BillingClock }>({
  clock: async ({}, provide, testInfo) => {
    const scope = new ClockScope(backendClock);
    const clock = await scope.open(testInfo.config.workers);
    try {
      await provide(clock);
    } finally {
      await scope.close();
    }
  },
});

// `provisionTenant` and the signup helper call this before creating a tenant.
export async function assertCleanClockNow(): Promise<void> {
  assertCleanClock(await backendClock.offsetMs(), isClockScopeActive());
}
