/**
 * The nine tenant-purge participants, in the order of `CHK_billing_tenant_purge_steps_participant`
 * (migration `1748500000039-CreateBillingSchema.ts`). The one copy the backend and the web share:
 * the backend reaches it through `@ikaro/types/protocol/purge-participants` (its root barrel is not
 * allowed), the web through the package root. `PLATFORM` is the root step: it runs last, after the
 * other eight (docs/DOMAIN_EVENTS.md § TenantPurgeRootRequested).
 */
export const PURGE_PARTICIPANTS = [
  'BOOKING',
  'CUSTOMER',
  'STAFF',
  'LOYALTY',
  'NOTIFICATION',
  'PLATFORM',
  'BILLING',
  'STORAGE',
  'PROVIDER',
] as const;
export type PurgeParticipant = (typeof PURGE_PARTICIPANTS)[number];
