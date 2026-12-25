import {
  PURGE_PROVIDER_MAX_ATTEMPTS,
  PURGE_PROVIDER_RETRY_DELAY_MS,
  PURGE_PROVIDER_UNVERIFIED_TRACK_CAP,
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
  /**
   * Charges the provider says are paid but the local state refused, each once: a charge met again on
   * a later pass is the same entry, so the total is exact however the set changes between passes.
   */
  paymentUnverifiedIds: string[];
  /** More than the tracking cap were found: the total is then a lower bound. */
  paymentUnverifiedOverflow: boolean;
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
    paymentUnverifiedIds: [],
    paymentUnverifiedOverflow: false,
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
    paymentUnverifiedOverflow: raw.paymentUnverifiedOverflow === true,
  };
}

export function withUnverifiedPayment(
  checkpoint: PurgeProviderCheckpoint,
  chargeId: string,
): PurgeProviderCheckpoint {
  if (checkpoint.paymentUnverifiedIds.includes(chargeId)) return checkpoint;
  if (checkpoint.paymentUnverifiedIds.length >= PURGE_PROVIDER_UNVERIFIED_TRACK_CAP) {
    return checkpoint.paymentUnverifiedOverflow
      ? checkpoint
      : { ...checkpoint, paymentUnverifiedOverflow: true };
  }
  return {
    ...checkpoint,
    paymentUnverifiedIds: [...checkpoint.paymentUnverifiedIds, chargeId],
  };
}

/** The wait after `completedPasses` complete passes: 2, 4, 8, 16 s for the defaults. */
export function retryDelayMs(completedPasses: number): number {
  return PURGE_PROVIDER_RETRY_DELAY_MS * 2 ** Math.max(0, completedPasses - 1);
}

export function attemptsLeft(checkpoint: PurgeProviderCheckpoint): boolean {
  return checkpoint.completedPasses < PURGE_PROVIDER_MAX_ATTEMPTS;
}
