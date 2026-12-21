export const FRONTEND_REVALIDATION_PORT = Symbol('IFrontendRevalidationPort');

export interface IFrontendRevalidationPort {
  /** Best effort: a failure is logged and swallowed (the ISR window ends the staleness). */
  revalidate(slug: string): Promise<void>;
  /**
   * Same request, but a network error or a non-2xx answer throws. For a caller that must retry
   * (the tenant purge's root step, M27-S14); the best-effort `revalidate` callers keep theirs.
   */
  revalidateOrThrow(slug: string): Promise<void>;
}
