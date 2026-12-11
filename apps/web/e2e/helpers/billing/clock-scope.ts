// The logic of the billing dev-clock scope, kept free of the backend helper so a unit spec can run it
// with an injected transport and without the E2E environment keys (`auth/shared.ts` throws at
// import when they are missing). `billing-clock.ts` wires the real transport and the Playwright
// fixture around it.
//
// Why a scope per test and not a project, a CI leg or describe-level hooks (M26-S35 discovery): the
// dev clock is process-global and only moves forward, CI already runs one worker and each leg has
// its own stack, so what a clock-moving test needs is a guaranteed zero offset at its start and its
// end, per test and per retry.

export interface ClockStep {
  readonly days?: number;
  readonly hours?: number;
}

// The three calls the backend's dev clock offers (reset, read, advance), as an interface so a spec
// can inject an in-memory one. `billing-clock.ts` is the only file that names the real routes.
export interface ClockTransport {
  reset(): Promise<void>;
  offsetMs(): Promise<number>;
  advance(step: ClockStep): Promise<void>;
}

// What a spec that moves time is handed: the only way to advance the clock.
export interface BillingClock {
  advance(step: ClockStep): Promise<void>;
  offsetMs(): Promise<number>;
}

export const SINGLE_WORKER_MESSAGE = 'must run with one worker';

// A spec that changes state every worker shares (the process-global dev clock, the shared owner
// hotsite) runs with one worker: CI already does, locally pass `--workers=1`.
export function assertSingleWorker(
  workers: number | undefined,
  what = 'moves the billing dev clock',
): void {
  if (workers !== 1) {
    throw new Error(
      `A spec that ${what} ${SINGLE_WORKER_MESSAGE} (it changes state every worker shares): ` +
        `run it with \`--workers=1\`. CI already does. (workers: ${String(workers)})`,
    );
  }
}

// The scope is open between `open()` and `close()` of one test. Module state is per worker process,
// and a clock-moving test runs on a worker of its own, so one flag is enough.
let scopeActive = false;

export function isClockScopeActive(): boolean {
  return scopeActive;
}

export const DIRTY_CLOCK_MESSAGE =
  'The billing dev clock is not at its real time (offset is not 0) and this test is not inside a clock ' +
  'scope: an earlier clock-moving test left it moved. Reset it with `POST /internal/dev/clock/reset`.';

// A tenant created while the clock is moved would be born in the wrong time: a spec that creates one
// outside a clock scope fails here instead of being poisoned silently.
export function assertCleanClock(offsetMs: number, inClockScope: boolean): void {
  if (offsetMs !== 0 && !inClockScope) {
    throw new Error(`${DIRTY_CLOCK_MESSAGE} (offsetMs: ${String(offsetMs)})`);
  }
}

export class ClockScope {
  constructor(private readonly transport: ClockTransport) {}

  // Setup of a clock-moving test: one worker only, the clock back at its real time, then the control.
  async open(workers: number | undefined): Promise<BillingClock> {
    assertSingleWorker(workers);
    await this.transport.reset();
    scopeActive = true;
    return {
      advance: (step) => this.transport.advance(step),
      offsetMs: () => this.transport.offsetMs(),
    };
  }

  // Teardown, run after a pass, a failure and a timeout alike: reset again, then check the backend
  // answers zero, so a test that ends with a moved clock fails instead of leaving it to the next one.
  async close(): Promise<void> {
    try {
      await this.transport.reset();
      const offset = await this.transport.offsetMs();
      if (offset !== 0) {
        throw new Error(
          `The billing dev clock is still moved after its reset (offsetMs: ${offset}).`,
        );
      }
    } finally {
      scopeActive = false;
    }
  }
}
