import { Inject, Injectable } from '@nestjs/common';
import type { AggregateRoot } from '../../domain/aggregate-root';
import { IDomainEventPublisher } from '../../ports/domain-event-publisher.port';
import {
  BULK_OUTBOX_PUBLISHER,
  IBulkOutboxPublisher,
} from '../../ports/bulk-outbox-publisher.port';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../ports/outbox-publisher.port';
import { drainDomainEvents, drainDomainEventsMany } from './drain-domain-events';

// The use-case-facing face of drainDomainEvents(): the same helper every repository's save() calls,
// reachable from application code, which may not import shared/infrastructure/ directly.
@Injectable()
export class OutboxDomainEventPublisher implements IDomainEventPublisher {
  constructor(
    @Inject(OUTBOX_PUBLISHER) private readonly outboxPublisher: IOutboxPublisher,
    @Inject(BULK_OUTBOX_PUBLISHER) private readonly bulkPublisher: IBulkOutboxPublisher,
  ) {}

  async publishPending(aggregate: AggregateRoot): Promise<void> {
    await drainDomainEvents(aggregate, this.outboxPublisher);
  }

  async publishPendingMany(aggregates: readonly AggregateRoot[]): Promise<void> {
    await drainDomainEventsMany(aggregates, this.bulkPublisher);
  }
}
