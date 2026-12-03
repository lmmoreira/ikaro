import type { AggregateRoot } from '../../shared/domain/aggregate-root';
import { drainDomainEvents } from '../../shared/infrastructure/outbox/drain-domain-events';
import { IDomainEventPublisher } from '../../shared/ports/domain-event-publisher.port';
import { IOutboxPublisher } from '../../shared/ports/outbox-publisher.port';

/**
 * Test twin of OutboxDomainEventPublisher: drains the aggregate's pending events into the given
 * outbox double (an InMemoryEventBus or InMemoryOutboxPublisher) and counts the calls, so a spec can
 * tell an event-only use case from one that wrote through a repository save().
 */
export class InMemoryDomainEventPublisher implements IDomainEventPublisher {
  publishPendingCallCount = 0;

  constructor(private readonly outboxPublisher: IOutboxPublisher) {}

  async publishPending(aggregate: AggregateRoot): Promise<void> {
    this.publishPendingCallCount++;
    await drainDomainEvents(aggregate, this.outboxPublisher);
  }
}
