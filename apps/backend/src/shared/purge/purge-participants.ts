/**
 * The nine tenant-purge participants, in the order of `CHK_billing_tenant_purge_steps_participant`
 * (migration `1748500000039-CreateBillingSchema.ts`). The only TypeScript copy: the event and the
 * Billing aggregate import it, and an integration round trip proves the CHECK accepts every value.
 * `PLATFORM` is the root step: it runs last, after the other eight (docs/DOMAIN_EVENTS.md
 * § TenantPurgeRootRequested).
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

/** The root step: PLATFORM erases the tenant row and the slug last. */
export const ROOT_PURGE_PARTICIPANT: PurgeParticipant = 'PLATFORM';

/** The participants that run before the root: when all of them are recorded the root is requested. */
export const NON_ROOT_PURGE_PARTICIPANTS: readonly PurgeParticipant[] = PURGE_PARTICIPANTS.filter(
  (participant) => participant !== ROOT_PURGE_PARTICIPANT,
);

export function isPurgeParticipant(value: unknown): value is PurgeParticipant {
  return typeof value === 'string' && (PURGE_PARTICIPANTS as readonly string[]).includes(value);
}
