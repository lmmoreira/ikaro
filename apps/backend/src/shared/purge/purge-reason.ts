/**
 * Why a purge was requested, in the order of `CHK_billing_tenant_purge_jobs_reason` (migration
 * `1748500000039-CreateBillingSchema.ts`). Lives here, not in Billing's domain, because the
 * shared `TenantPurgeRequested` event carries it and `shared/` never imports a context.
 */
export const PURGE_REASONS = [
  'SUSPENSION_AGE',
  'SELF_SERVICE_DISCARD',
  'OPERATOR_REQUEST',
] as const;
export type PurgeReason = (typeof PURGE_REASONS)[number];
