import { AggregateRoot } from '../../domain/aggregate-root';
import { IOutboxPublisher } from '../../ports/outbox-publisher.port';

// Repository save() hook (TD24-S02, D6): drains an aggregate's pending domain events into the
// outbox, inside the same ambient transaction as the business write. Shared by the
// event-emitting aggregates' repositories and their in-memory test doubles, so both can't drift
// from each other. A use case that raises an event and has nothing to write reaches the same drain
// through OutboxDomainEventPublisher (IDomainEventPublisher), since application code may not import
// shared/infrastructure/.
export async function drainDomainEvents(
  aggregate: AggregateRoot,
  outboxPublisher: IOutboxPublisher,
): Promise<void> {
  for (const event of aggregate.clearDomainEvents()) {
    await outboxPublisher.publish(event);
  }
}
