import { Envelope } from '../domain/envelope';

export const BULK_OUTBOX_PUBLISHER = Symbol('IBulkOutboxPublisher');

// The bulk path, a port of its own so the many producers that publish one event at a time (and the
// many test doubles that stand in for them) are not forced to grow a method they never call. A
// producer that fans one business action out to many tenants in ONE transaction (the operator
// price change, UC-112) hands every envelope here: they are inserted in the caller's transaction
// with multi-row statements and are NOT dispatched inline after commit, so the request never waits
// on the transport; the outbox sweep delivers them. `OUTBOX_INLINE_DISPATCH_ENABLED` governs
// `IOutboxPublisher.publish` only and never changes this. Must run inside `ITransactionManager.run()`.
export interface IBulkOutboxPublisher {
  publishMany(events: readonly Envelope[]): Promise<void>;
}
