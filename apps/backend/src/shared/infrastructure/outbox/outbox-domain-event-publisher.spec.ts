import { AggregateRoot } from '../../domain/aggregate-root';
import type { DomainEvent } from '../../domain/domain-event';
import { StaffInvitedEventBuilder } from '../../../test/builders/staff/staff-invited-event.builder';
import { InMemoryEventBus } from '../../../test/infrastructure/in-memory-event-bus';
import { InMemoryOutboxPublisher } from '../../../test/infrastructure/in-memory-outbox-publisher';
import { OutboxDomainEventPublisher } from './outbox-domain-event-publisher';

// The smallest aggregate that can hold events: the publisher only reads the pending list through
// the AggregateRoot contract, so a context's aggregate is not needed to prove it.
class RaisingAggregate extends AggregateRoot {
  raise(event: DomainEvent): void {
    this.addDomainEvent(event);
  }
}

describe('OutboxDomainEventPublisher', () => {
  let outbox: InMemoryEventBus;
  let bulk: InMemoryOutboxPublisher;
  let publisher: OutboxDomainEventPublisher;

  beforeEach(() => {
    outbox = new InMemoryEventBus();
    bulk = new InMemoryOutboxPublisher();
    publisher = new OutboxDomainEventPublisher(outbox, bulk);
  });

  it('publishes the events the aggregate raised, in the order it raised them', async () => {
    const aggregate = new RaisingAggregate();
    const first = new StaffInvitedEventBuilder().withStaffId('staff-1').build();
    const second = new StaffInvitedEventBuilder().withStaffId('staff-2').build();
    aggregate.raise(first);
    aggregate.raise(second);

    await publisher.publishPending(aggregate);

    expect(outbox.published).toEqual([first, second]);
  });

  it('leaves nothing pending on the aggregate, so a second call publishes nothing', async () => {
    const aggregate = new RaisingAggregate();
    aggregate.raise(new StaffInvitedEventBuilder().build());

    await publisher.publishPending(aggregate);
    await publisher.publishPending(aggregate);

    expect(outbox.published).toHaveLength(1);
    expect(aggregate.domainEvents).toHaveLength(0);
  });

  it('publishes nothing for an aggregate that raised nothing', async () => {
    await publisher.publishPending(new RaisingAggregate());

    expect(outbox.published).toHaveLength(0);
    expect(outbox.publishCallCount).toBe(0);
  });

  it('lets an outbox failure reach the caller, so the caller transaction rolls back', async () => {
    const aggregate = new RaisingAggregate();
    aggregate.raise(new StaffInvitedEventBuilder().build());
    outbox.failNextPublish(new Error('outbox insert failed'));

    await expect(publisher.publishPending(aggregate)).rejects.toThrow('outbox insert failed');
  });

  describe('publishPendingMany()', () => {
    it('hands the pending events of every aggregate to the bulk publisher in one call', async () => {
      const first = new RaisingAggregate();
      const second = new RaisingAggregate();
      const a = new StaffInvitedEventBuilder().withStaffId('staff-1').build();
      const b = new StaffInvitedEventBuilder().withStaffId('staff-2').build();
      const c = new StaffInvitedEventBuilder().withStaffId('staff-3').build();
      first.raise(a);
      first.raise(b);
      second.raise(c);

      await publisher.publishPendingMany([first, second]);

      expect(bulk.publishManyBatches).toEqual([[a, b, c]]);
      expect(outbox.publishCallCount).toBe(0);
      expect(first.domainEvents).toHaveLength(0);
      expect(second.domainEvents).toHaveLength(0);
    });

    it('publishes nothing for aggregates that raised nothing', async () => {
      await publisher.publishPendingMany([new RaisingAggregate(), new RaisingAggregate()]);

      expect(bulk.published).toHaveLength(0);
    });
  });
});
