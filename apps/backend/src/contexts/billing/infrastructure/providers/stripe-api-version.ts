/**
 * The Stripe API version every call sends as `Stripe-Version` and every webhook endpoint is registered
 * with (`api_version`). An endpoint registered without one follows the account's default version, which
 * Stripe can change, so the pin lives in one place and the runbook recipe reads the same value
 * (`docs/STRIPE_PROVIDER.md` § 1, item 7).
 */
export const STRIPE_API_VERSION = '2026-12-16.endive';
