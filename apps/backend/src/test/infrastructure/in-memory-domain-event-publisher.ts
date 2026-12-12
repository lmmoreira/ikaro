import type { AggregateRoot } from '../../shared/domain/aggregate-root';
import {
  drainDomainEvents,
  drainDomainEventsMany,
} from '../../shared/infrastructure/outbox/drain-domain-events';
import { IDomainEventPublisher } from '../../shared/ports/domain-event-publisher.port';
import { IBulkOutboxPublisher } from '../../shared/ports/bulk-outbox-publisher.port';
import { IOutboxPublisher } from '../../shared/ports/outbox-publisher.port';

/**
 * Test twin of OutboxDomainEventPublisher: drains the aggregate's pending events into the given
 * outbox double (an InMemoryEventBus or InMemoryOutboxPublisher) and counts the calls, so a spec can
 * tell an event-only use case from one that wrote through a repository save().
 */
export class InMemoryDomainEventPublisher implements IDomainEventPublisher {
  publishPendingCallCount = 0;
  publishPendingManyCallCount = 0;

  constructor(
    private readonly outboxPublisher: IOutboxPublisher,
    private readonly bulkPublisher?: IBulkOutboxPublisher,
  ) {}

  async publishPending(aggregate: AggregateRoot): Promise<void> {
    this.publishPendingCallCount++;
    await drainDomainEvents(aggregate, this.outboxPublisher);
  }

  async publishPendingMany(aggregates: readonly AggregateRoot[]): Promise<void> {
    this.publishPendingManyCallCount++;
    if (!this.bulkPublisher) {
      throw new Error('InMemoryDomainEventPublisher needs a bulk publisher for publishPendingMany');
    }
    await drainDomainEventsMany(aggregates, this.bulkPublisher);
  }
}
