import { PURGE_PARTICIPANTS } from '@ikaro/types/protocol/purge-participants';
import type { PurgeParticipant } from '@ikaro/types/protocol/purge-participants';

/**
 * The nine tenant-purge participants live in `@ikaro/types` (one copy for the backend and the web);
 * they are re-exported here so every backend importer keeps its path. The order is that of
 * `CHK_billing_tenant_purge_steps_participant` (migration `1748500000039-CreateBillingSchema.ts`),
 * pinned by `purge-participants.spec.ts`; an integration round trip proves the CHECK accepts each.
 */
export { PURGE_PARTICIPANTS };
export type { PurgeParticipant };

/** The root step: PLATFORM erases the tenant row and the slug last. */
export const ROOT_PURGE_PARTICIPANT: PurgeParticipant = 'PLATFORM';

/** The participants that run before the root: when all of them are recorded the root is requested. */
export const NON_ROOT_PURGE_PARTICIPANTS: readonly PurgeParticipant[] = PURGE_PARTICIPANTS.filter(
  (participant) => participant !== ROOT_PURGE_PARTICIPANT,
);

export function isPurgeParticipant(value: unknown): value is PurgeParticipant {
  return typeof value === 'string' && (PURGE_PARTICIPANTS as readonly string[]).includes(value);
}
