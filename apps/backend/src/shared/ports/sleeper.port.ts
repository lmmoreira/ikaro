export const SLEEPER = Symbol('ISleeper');

/**
 * Waits for a while. A port, so a spec waits without a timer: it moves its clock instead
 * (`AdvancingSleeper`). The only caller today is the PROVIDER purge step's backoff between passes
 * (M27-S11), which waits inside one delivery and never inside a transaction.
 */
export interface ISleeper {
  wait(ms: number): Promise<void>;
}
