import type { AggregateRoot } from '../domain/aggregate-root';

export const DOMAIN_EVENT_PUBLISHER = Symbol('IDomainEventPublisher');

// The event-only path of an aggregate (docs/ENGINEERING_RULES_BACKEND.md § Aggregate domain events →
// outbox). Normally an aggregate's events leave through its repository's save(), which writes the row
// and then drains them. A use case whose aggregate method changes no state (it only re-raises an
// event) has nothing to write, and a save() would rewrite the whole row from a possibly stale read.
// It calls publishPending() instead: the aggregate's pending events go into the outbox, inside the
// caller's transaction, and no row is written. Call it inside `ITransactionManager.run()`, like save():
// the outbox insert throws OutboxPublishedOutsideTransactionError when no transaction is active.
export interface IDomainEventPublisher {
  publishPending(aggregate: AggregateRoot): Promise<void>;
}
