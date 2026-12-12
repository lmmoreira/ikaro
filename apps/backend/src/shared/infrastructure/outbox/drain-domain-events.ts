import { AggregateRoot } from '../../domain/aggregate-root';
import { IBulkOutboxPublisher } from '../../ports/bulk-outbox-publisher.port';
import { IOutboxPublisher } from '../../ports/outbox-publisher.port';

// Repository save() hook (TD24-S02, D6): drains an aggregate's pending domain events into the
// outbox, inside the same ambient transaction as the business write. Shared by the
// event-emitting aggregates' repositories and their in-memory test doubles, so both can't drift
// from each other. A use case that raises an event and has nothing to write reaches the same drain
// through OutboxDomainEventPublisher (IDomainEventPublisher), since application code may not import
// shared/infrastructure/.
// The bulk twin: every aggregate's pending events leave through ONE `publishMany` call, so a fan-out
// over many aggregates is multi-row inserts (no inline dispatch) instead of one insert per event.
export async function drainDomainEventsMany(
  aggregates: readonly AggregateRoot[],
  bulkPublisher: IBulkOutboxPublisher,
): Promise<void> {
  const events = aggregates.flatMap((aggregate) => aggregate.clearDomainEvents());
  await bulkPublisher.publishMany(events);
}

export async function drainDomainEvents(
  aggregate: AggregateRoot,
  outboxPublisher: IOutboxPublisher,
): Promise<void> {
  for (const event of aggregate.clearDomainEvents()) {
    await outboxPublisher.publish(event);
  }
}
