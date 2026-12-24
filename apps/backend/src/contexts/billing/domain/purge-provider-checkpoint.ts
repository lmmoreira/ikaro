import {
  PURGE_PROVIDER_MAX_ATTEMPTS,
  PURGE_PROVIDER_RETRY_DELAY_MS,
  PURGE_PROVIDER_UNVERIFIED_ID_CAP,
} from './billing-constants';

/**
 * Where the PROVIDER purge step stands (M27-S11), stored in the work row's checkpoint: a fixed
 * size however many charges there are. A pass counts only once it is **complete**
 * (`completedPasses` rises at its end), so a crash or a continuation can never use up an attempt
 * without a provider call; `afterId` is the page cursor inside the pass in progress.
 */
export interface PurgeProviderCheckpoint {
  completedPasses: number;
  /** The last charge id attempted in the pass in progress; `null` before the pass starts. */
  afterId: string | null;
  /**
   * The charge being settled right now: saved before its attempt and cleared after, so a crash
   * between the payment's save and the checkpoint's save is recovered on resume (the charge is
   * `PAID`: it counts as a payment this step recorded).
   */
  inFlightId: string | null;
  /** ISO-8601: no provider call before this instant (the backoff after a complete pass). */
  notBefore: string | null;
  /** ISO-8601: when the first delivery started; the payments at or after it landed while the purge ran. */
  startedAt: string;
  /** The size of the unresolved set when the step started. */
  found: number;
  /** Payments this step recorded (the provider said paid and the fact was applied). */
  paid: number;
  /** Charges the provider says are paid but the local state refused, capped for the warning. */
  paymentUnverifiedIds: string[];
  paymentUnverifiedTotal: number;
  /**
   * The highest charge id counted beyond the id cap. A pass walks ids in ascending order, so a
   * charge at or below it was counted in an earlier pass and is not counted again.
   */
  overCapHighId: string | null;
}

export function newCheckpoint(startedAt: Date, found: number): PurgeProviderCheckpoint {
  return {
    completedPasses: 0,
    afterId: null,
    inFlightId: null,
    notBefore: null,
    startedAt: startedAt.toISOString(),
    found,
    paid: 0,
    overCapHighId: null,
    paymentUnverifiedIds: [],
    paymentUnverifiedTotal: 0,
  };
}

/** The stored checkpoint, or `null` for a first delivery (an empty or foreign object). */
export function parseCheckpoint(
  raw: Readonly<Record<string, unknown>>,
): PurgeProviderCheckpoint | null {
  if (typeof raw.startedAt !== 'string' || typeof raw.found !== 'number') return null;
  const ids = Array.isArray(raw.paymentUnverifiedIds)
    ? raw.paymentUnverifiedIds.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    completedPasses: typeof raw.completedPasses === 'number' ? raw.completedPasses : 0,
    afterId: typeof raw.afterId === 'string' ? raw.afterId : null,
    inFlightId: typeof raw.inFlightId === 'string' ? raw.inFlightId : null,
    notBefore: typeof raw.notBefore === 'string' ? raw.notBefore : null,
    startedAt: raw.startedAt,
    found: raw.found,
    paid: typeof raw.paid === 'number' ? raw.paid : 0,
    paymentUnverifiedIds: ids,
    paymentUnverifiedTotal:
      typeof raw.paymentUnverifiedTotal === 'number' ? raw.paymentUnverifiedTotal : ids.length,
    overCapHighId: typeof raw.overCapHighId === 'string' ? raw.overCapHighId : null,
  };
}

export function withUnverifiedPayment(
  checkpoint: PurgeProviderCheckpoint,
  chargeId: string,
): PurgeProviderCheckpoint {
  if (checkpoint.paymentUnverifiedIds.includes(chargeId)) return checkpoint;
  if (checkpoint.paymentUnverifiedIds.length < PURGE_PROVIDER_UNVERIFIED_ID_CAP) {
    return {
      ...checkpoint,
      paymentUnverifiedIds: [...checkpoint.paymentUnverifiedIds, chargeId],
      paymentUnverifiedTotal: checkpoint.paymentUnverifiedTotal + 1,
    };
  }
  // Beyond the cap the id is not kept: a charge already counted in an earlier pass is skipped.
  if (checkpoint.overCapHighId !== null && chargeId <= checkpoint.overCapHighId) return checkpoint;
  return {
    ...checkpoint,
    paymentUnverifiedTotal: checkpoint.paymentUnverifiedTotal + 1,
    overCapHighId: chargeId,
  };
}

/** The wait after `completedPasses` complete passes: 2, 4, 8, 16 s for the defaults. */
export function retryDelayMs(completedPasses: number): number {
  return PURGE_PROVIDER_RETRY_DELAY_MS * 2 ** Math.max(0, completedPasses - 1);
}

export function attemptsLeft(checkpoint: PurgeProviderCheckpoint): boolean {
  return checkpoint.completedPasses < PURGE_PROVIDER_MAX_ATTEMPTS;
}
