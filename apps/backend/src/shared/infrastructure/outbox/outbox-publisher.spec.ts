import { ITracingPort } from '@ikaro/observability';
import { makeConfigService } from '../../../test/infrastructure/fake-config-service';
import { InMemoryOutboxRepository } from '../../../test/infrastructure/in-memory-outbox.repository';
import { StubCommand, StubEvent } from '../../../test/infrastructure/stub-envelope-classes';
import { OutboxPublisher } from './outbox-publisher';
import { OutboxRelayService } from './outbox-relay.service';

// Injects a fixed, recognisable carrier instead of talking to real OTel primitives — this suite
// only needs to prove OutboxPublisher captures whatever ITracingPort.injectContext() produces
// onto the event before insert (TD28); the inject/extract linkage itself is covered by
// packages/observability/src/otel-tracing-adapter.spec.ts.
class FakeTracingPort implements ITracingPort {
  setActiveSpanAttributes(): void {
    /* unused by this suite */
  }
  getActiveTraceContext(): undefined {
    return undefined;
  }
  injectContext(carrier: Record<string, string>): void {
    carrier['traceparent'] = '00-fake-trace-01';
  }
  runWithExtractedContext<T>(_carrier: Record<string, string>, fn: () => T): T {
    return fn();
  }
  startActiveSpan<T>(_name: string, fn: () => T): T {
    return fn();
  }
}

describe('OutboxPublisher', () => {
  let outboxRepo: InMemoryOutboxRepository;
  let relay: jest.Mocked<OutboxRelayService>;

  beforeEach(() => {
    outboxRepo = new InMemoryOutboxRepository();
    relay = {
      relay: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<OutboxRelayService>;
  });

  describe('publish()', () => {
    it('uses eventId as the dedup key when the event has no dedupKey', async () => {
      outboxRepo.setNextInsertId('row-1');
      const publisher = new OutboxPublisher(outboxRepo, relay, makeConfigService());
      const event = new StubEvent('tenant-1', 'corr-1', { value: 'x' });

      await publisher.publish(event);

      expect(outboxRepo.inserted).toEqual([{ event, dedupKey: event.eventId }]);
    });

    it('uses Command.dedupKey for a Command, ignoring eventId (cron-published events)', async () => {
      outboxRepo.setNextInsertId('row-1');
      const publisher = new OutboxPublisher(outboxRepo, relay, makeConfigService());
      const command = new StubCommand(
        'tenant-1',
        'corr-1',
        { value: 'x' },
        'PointsExpiringSoon:t1:c1:2026-07-11',
      );

      await publisher.publish(command);

      expect(outboxRepo.inserted).toEqual([
        { event: command, dedupKey: 'PointsExpiringSoon:t1:c1:2026-07-11' },
      ]);
    });

    it('schedules relay dispatch for the inserted row id when inline dispatch is enabled', async () => {
      outboxRepo.setNextInsertId('row-1');
      const publisher = new OutboxPublisher(
        outboxRepo,
        relay,
        makeConfigService({ OUTBOX_INLINE_DISPATCH_ENABLED: true }),
      );

      await publisher.publish(new StubEvent('tenant-1', 'corr-1', { value: 'x' }));

      expect(relay.relay).toHaveBeenCalledWith(['row-1']);
    });

    it('does not schedule dispatch when a conflicting insert returns no row', async () => {
      outboxRepo.setNextInsertId(undefined);
      const publisher = new OutboxPublisher(
        outboxRepo,
        relay,
        makeConfigService({ OUTBOX_INLINE_DISPATCH_ENABLED: true }),
      );

      await publisher.publish(new StubEvent('tenant-1', 'corr-1', { value: 'x' }));

      expect(relay.relay).not.toHaveBeenCalled();
    });

    it('does not schedule dispatch when OUTBOX_INLINE_DISPATCH_ENABLED=false', async () => {
      outboxRepo.setNextInsertId('row-1');
      const publisher = new OutboxPublisher(
        outboxRepo,
        relay,
        makeConfigService({ OUTBOX_INLINE_DISPATCH_ENABLED: false }),
      );

      await publisher.publish(new StubEvent('tenant-1', 'corr-1', { value: 'x' }));

      expect(relay.relay).not.toHaveBeenCalled();
    });

    it('swallows a relay failure — publish() never rejects', async () => {
      outboxRepo.setNextInsertId('row-1');
      relay.relay.mockRejectedValue(new Error('pubsub down'));
      const publisher = new OutboxPublisher(
        outboxRepo,
        relay,
        makeConfigService({ OUTBOX_INLINE_DISPATCH_ENABLED: true }),
      );

      await expect(
        publisher.publish(new StubEvent('tenant-1', 'corr-1', { value: 'x' })),
      ).resolves.toBeUndefined();
    });

    it('captures the active trace context onto the event before inserting it (TD28)', async () => {
      outboxRepo.setNextInsertId('row-1');
      const publisher = new OutboxPublisher(
        outboxRepo,
        relay,
        makeConfigService(),
        new FakeTracingPort(),
      );
      const event = new StubEvent('tenant-1', 'corr-1', { value: 'x' });

      await publisher.publish(event);

      expect(event.traceContext).toEqual({ traceparent: '00-fake-trace-01' });
      expect(outboxRepo.inserted).toEqual([
        {
          event: expect.objectContaining({ traceContext: { traceparent: '00-fake-trace-01' } }),
          dedupKey: event.eventId,
        },
      ]);
    });
  });

  describe('publishMany()', () => {
    it('inserts every envelope with its dedup key: eventId, or the Command dedupKey', async () => {
      const publisher = new OutboxPublisher(outboxRepo, relay, makeConfigService());
      const event = new StubEvent('tenant-1', 'corr-1', { value: 'x' });
      const command = new StubCommand(
        'tenant-2',
        'corr-2',
        { value: 'y' },
        'Reminder:t2:2026-12-11',
      );

      await publisher.publishMany([event, command]);

      expect(outboxRepo.inserted).toEqual([
        { event, dedupKey: event.eventId },
        { event: command, dedupKey: 'Reminder:t2:2026-12-11' },
      ]);
    });

    it('captures the active trace context onto every event, each with its own copy', async () => {
      const publisher = new OutboxPublisher(
        outboxRepo,
        relay,
        makeConfigService(),
        new FakeTracingPort(),
      );
      const first = new StubEvent('tenant-1', 'corr-1', { value: 'x' });
      const second = new StubEvent('tenant-2', 'corr-2', { value: 'y' });

      await publisher.publishMany([first, second]);

      expect(first.traceContext).toEqual({ traceparent: '00-fake-trace-01' });
      expect(second.traceContext).toEqual({ traceparent: '00-fake-trace-01' });
      expect(first.traceContext).not.toBe(second.traceContext);
    });

    it.each([true, false])(
      'never dispatches inline, with OUTBOX_INLINE_DISPATCH_ENABLED=%s: the sweep delivers',
      async (inline) => {
        const publisher = new OutboxPublisher(
          outboxRepo,
          relay,
          makeConfigService({ OUTBOX_INLINE_DISPATCH_ENABLED: inline }),
        );

        await publisher.publishMany([new StubEvent('tenant-1', 'corr-1', { value: 'x' })]);

        expect(relay.relay).not.toHaveBeenCalled();
      },
    );

    it('writes nothing for an empty list', async () => {
      const publisher = new OutboxPublisher(outboxRepo, relay, makeConfigService());

      await publisher.publishMany([]);

      expect(outboxRepo.inserted).toHaveLength(0);
    });
  });
});
