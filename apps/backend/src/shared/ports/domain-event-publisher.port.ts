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

  // The bulk face of the same path: the pending events of every aggregate go in with multi-row
  // inserts and are not dispatched inline (`IOutboxPublisher.publishMany`). For a fan-out of one
  // business action over many aggregates that changes none of them (UC-112's price announcement).
  publishPendingMany(aggregates: readonly AggregateRoot[]): Promise<void>;
}
