// @tier standard

import { DataSource, Repository } from 'typeorm';
import { ITracingPort } from '@ikaro/observability';
import { TenantEntity } from '../../../contexts/platform/infrastructure/entities/tenant.entity';
import { TenantEntityBuilder } from '../../../test/builders/platform/tenant-entity.builder';
import { makeConfigService } from '../../../test/infrastructure/fake-config-service';
import { InMemoryEventBus } from '../../../test/infrastructure/in-memory-event-bus';
import { InMemoryInboxRepository } from '../../../test/infrastructure/in-memory-inbox.repository';
import { StubCommand, StubEvent } from '../../../test/infrastructure/stub-envelope-classes';
import { ScopedTypeOrmOutboxRepository } from '../../../test/infrastructure/scoped-typeorm-outbox.repository';
import { createTestDataSource } from '../../../test/test-datasource';
import { uuidv7 } from '../../domain/uuid-v7';
import { Envelope } from '../../domain/envelope';
import { getActiveEntityManager } from '../transaction-context';
import { TypeOrmTransactionManager } from '../typeorm-transaction-manager';
import { OutboxEventEntity } from './outbox-event.entity';
import { OutboxPublishedOutsideTransactionError } from './outbox-published-outside-transaction.error';
import { OutboxPublisher } from './outbox-publisher';
import { OutboxRelayService } from './outbox-relay.service';
import { TypeOrmOutboxRepository } from './typeorm-outbox.repository';

// Models "which trace is active" as a plain mutable id instead of talking to real OTel
// primitives — apps/backend's own ESLint rule keeps raw @opentelemetry/* imports out of every
// file except packages/observability (that's where the real SDK-level inject/extract/span
// linkage is proven, packages/observability/src/otel-tracing-adapter.spec.ts). This fake's job
// is narrower and specific to this backend-integration test (PR review, 2026-07-21): prove that
// OutboxPublisher/OutboxRelayService thread the trace captured at *insert* time through to the
// consumer span, not whatever trace happens to be active when the sweep later relays the row.
class FakeTracingPort implements ITracingPort {
  private activeTraceId: string | undefined;
  readonly startedSpans: Array<{ name: string; parentTraceId: string | undefined }> = [];

  setActiveTraceId(id: string | undefined): void {
    this.activeTraceId = id;
  }

  setActiveSpanAttributes(): void {
    /* unused by this suite */
  }
  getActiveTraceContext(): undefined {
    return undefined;
  }

  injectContext(carrier: Record<string, string>): void {
    if (this.activeTraceId) {
      carrier['x-fake-trace-id'] = this.activeTraceId;
    }
  }

  runWithExtractedContext<T>(carrier: Record<string, string>, fn: () => T): T {
    const extracted = carrier['x-fake-trace-id'];
    const previous = this.activeTraceId;
    this.activeTraceId = extracted ?? previous;
    try {
      return fn();
    } finally {
      this.activeTraceId = previous;
    }
  }

  startActiveSpan<T>(name: string, fn: () => T): T {
    this.startedSpans.push({ name, parentTraceId: this.activeTraceId });
    return fn();
  }
}

describe('OutboxPublisher (integration)', () => {
  let ds: DataSource;
  let outboxRepo: Repository<OutboxEventEntity>;
  let typeOrmOutboxRepo: TypeOrmOutboxRepository;
  let tenantRepo: Repository<TenantEntity>;
  let txManager: TypeOrmTransactionManager;
  let eventBus: InMemoryEventBus;

  beforeAll(async () => {
    ds = await createTestDataSource();
    outboxRepo = ds.getRepository(OutboxEventEntity);
    typeOrmOutboxRepo = new TypeOrmOutboxRepository(outboxRepo);
    tenantRepo = ds.getRepository(TenantEntity);
    txManager = new TypeOrmTransactionManager(ds);
  });

  afterAll(async () => {
    await ds.destroy();
  });

  beforeEach(() => {
    eventBus = new InMemoryEventBus();
  });

  function makePublisher(inlineDispatchEnabled = true): OutboxPublisher {
    const config = makeConfigService({ OUTBOX_INLINE_DISPATCH_ENABLED: inlineDispatchEnabled });
    const relay = new OutboxRelayService(
      typeOrmOutboxRepo,
      eventBus,
      new InMemoryInboxRepository(),
      config,
      txManager,
    );
    return new OutboxPublisher(typeOrmOutboxRepo, relay, config);
  }

  it('rolls back the outbox row together with the business write when the transaction throws', async () => {
    const publisher = makePublisher();
    const tenantId = uuidv7();
    const event = new StubEvent(tenantId, uuidv7(), { value: 'x' });

    await expect(
      txManager.run(async () => {
        // Must use the ambient EntityManager (not the base-DataSource-bound tenantRepo) to
        // actually join this transaction — a plain repo.save() would commit standalone.
        await getActiveEntityManager()!.save(
          TenantEntity,
          new TenantEntityBuilder().withId(tenantId).withSlug(`outbox-eb-rb-${tenantId}`).build(),
        );
        await publisher.publish(event);
        throw new Error('force rollback');
      }),
    ).rejects.toThrow('force rollback');

    expect(await outboxRepo.findOne({ where: { id: event.eventId } })).toBeNull();
    expect(await tenantRepo.findOne({ where: { id: tenantId } })).toBeNull();
    expect(eventBus.publishCallCount).toBe(0);
  });

  it('commits the outbox row together with the business write and dispatches inline after commit', async () => {
    const publisher = makePublisher(true);
    const tenantId = uuidv7();
    const event = new StubEvent(tenantId, uuidv7(), { value: 'x' });

    await txManager.run(async () => {
      await getActiveEntityManager()!.save(
        TenantEntity,
        new TenantEntityBuilder().withId(tenantId).withSlug(`outbox-eb-commit-${tenantId}`).build(),
      );
      await publisher.publish(event);
    });

    const outboxRow = await outboxRepo.findOne({ where: { id: event.eventId } });
    expect(outboxRow).not.toBeNull();
    expect(outboxRow!.publishedAt).not.toBeNull();
    expect(await tenantRepo.findOne({ where: { id: tenantId } })).not.toBeNull();
    expect(eventBus.publishCallCount).toBe(1);
  });

  it('rejects when published outside any transaction (TD24-S03 — every publish site must wrap itself)', async () => {
    const publisher = makePublisher(false);
    const event = new StubEvent(uuidv7(), uuidv7(), { value: 'x' });

    await expect(publisher.publish(event)).rejects.toThrow(OutboxPublishedOutsideTransactionError);

    const outboxRow = await outboxRepo.findOne({ where: { id: event.eventId } });
    expect(outboxRow).toBeNull();
  });

  it('is a no-op on a conflicting dedup_key — no new row, no dispatch for the losing attempt', async () => {
    const publisher = makePublisher(true);
    const tenantId = uuidv7();
    const dedupKey = `business-key-${uuidv7()}`;
    // Two Commands with different eventIds but the same dedupKey — mirrors a retried/overlapping
    // cron run constructing the same business fact twice.
    const first = new StubCommand(tenantId, uuidv7(), { value: 'x' }, dedupKey);

    // Each publish in its own transaction — mirrors two independent (overlapping/retried) job
    // runs each wrapping their own publish batch in txManager.run() (TD24-S03).
    await txManager.run(() => publisher.publish(first));
    eventBus.publishCallCount = 0;

    const second = new StubCommand(tenantId, uuidv7(), { value: 'y' }, dedupKey);
    await txManager.run(() => publisher.publish(second));

    const rows = await outboxRepo.find({ where: { dedupKey } });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(first.eventId);
    expect(eventBus.publishCallCount).toBe(0);
  });

  it('after-commit error isolation: a failing inline dispatch does not stop another event in the same tx from dispatching, and txManager.run() resolves normally', async () => {
    const publisher = makePublisher(true);
    const tenantId = uuidv7();
    const event1 = new StubEvent(tenantId, uuidv7(), { value: 'x' });
    const event2 = new StubEvent(tenantId, uuidv7(), { value: 'y' });

    eventBus.failNextPublish(new Error('pubsub down for event1'));

    await expect(
      txManager.run(async () => {
        await publisher.publish(event1);
        await publisher.publish(event2);
      }),
    ).resolves.toBeUndefined();

    expect(eventBus.publishCallCount).toBe(2);

    const row1 = await outboxRepo.findOne({ where: { id: event1.eventId } });
    const row2 = await outboxRepo.findOne({ where: { id: event2.eventId } });
    expect(row1!.publishedAt).toBeNull();
    expect(row2!.publishedAt).not.toBeNull();
  });

  it('swept dispatch (TD28, PR review 2026-07-21): the consumer span links to the trace active when the event was inserted, not the trace active when the sweep later relays it', async () => {
    const tracingPort = new FakeTracingPort();
    const config = makeConfigService({
      OUTBOX_INLINE_DISPATCH_ENABLED: false, // stays unpublished, so relaying it below is what a later sweep would do
    });

    // Simulates exactly what GcpPubSubEventBusAdapter.publish() + PubSubPushController do in
    // production: forward the relayed envelope's traceContext into the "message attributes" and
    // extract + start the consumer span from it — using the same tracingPort instance the
    // publish side used, so a regression that captures the wrong trace (e.g. context.active() at
    // actual-publish time instead of the stored traceContext) would be caught here.
    eventBus.onPublish = async (relayedEvent: Envelope) => {
      await tracingPort.runWithExtractedContext(relayedEvent.traceContext ?? {}, () =>
        tracingPort.startActiveSpan(`pubsub.event.${relayedEvent.eventName}`, () => undefined),
      );
    };

    const relay = new OutboxRelayService(
      typeOrmOutboxRepo,
      eventBus,
      new InMemoryInboxRepository(),
      config,
      txManager,
    );
    const publisher = new OutboxPublisher(typeOrmOutboxRepo, relay, config, tracingPort);
    const tenantId = uuidv7();
    const event = new StubEvent(tenantId, uuidv7(), { value: 'x' });

    // Original request: "origin-trace" is the active trace when the event is captured/persisted.
    tracingPort.setActiveTraceId('origin-trace');
    await txManager.run(() => publisher.publish(event));
    tracingPort.setActiveTraceId(undefined);

    // Time passes; a later, unrelated sweep tick runs under its own, different trace. Relayed by
    // this row's own id (not the table-wide sweep() batch) — this is a real Postgres test DB
    // shared with every other integration spec file, so a batch sweep with no filter would also
    // claim whatever other files' concurrently-running tests happen to leave unpublished. Targeting
    // this row specifically still exercises the identical eventBus.publish(asStoredEvent(row.payload))
    // call sweep() itself makes — same round-trip through real persistence, same mechanism.
    tracingPort.setActiveTraceId('sweep-trace');
    await relay.relay([event.eventId]);
    tracingPort.setActiveTraceId(undefined);

    expect(tracingPort.startedSpans).toEqual([
      { name: `pubsub.event.${StubEvent.name}`, parentTraceId: 'origin-trace' },
    ]);

    const row = await outboxRepo.findOne({ where: { id: event.eventId } });
    expect(row!.publishedAt).not.toBeNull();
  });

  describe('publishMany (M26-S38, the bulk path of a stateless fan-out)', () => {
    // Every row this block writes is removed afterwards, pass or fail: the database is shared.
    const created: string[] = [];
    const events = (tenantId: string, count: number) => {
      const made = Array.from(
        { length: count },
        () => new StubEvent(tenantId, uuidv7(), { value: 'x' }),
      );
      created.push(...made.map((e) => e.eventId));
      return made;
    };
    afterEach(async () => {
      await ds.query(`DELETE FROM "shared"."outbox" WHERE "id" = ANY($1::uuid[])`, [created]);
      created.length = 0;
    });

    // The sweep is the real one, but it hands the relay only this test's rows: the database is shared
    // with every other spec, and an unfiltered sweep would publish and mark theirs.
    const sweepRelayFor = (batch: readonly Envelope[]): OutboxRelayService =>
      new OutboxRelayService(
        new ScopedTypeOrmOutboxRepository(outboxRepo, new Set(batch.map((e) => e.eventId))),
        eventBus,
        new InMemoryInboxRepository(),
        makeConfigService({ OUTBOX_SWEEP_GRACE_SECONDS: 0, OUTBOX_SWEEP_BATCH_SIZE: 100_000 }),
        txManager,
      );

    it('inserts every row in one transaction and never dispatches inline, whatever the inline flag says', async () => {
      const publisher = makePublisher(true);
      const batch = events(uuidv7(), 1200);

      await txManager.run(() => publisher.publishMany(batch));

      const rows = await outboxRepo.find({
        where: batch.slice(0, 3).map((e) => ({ id: e.eventId })),
      });
      expect(rows).toHaveLength(3);
      expect(rows.every((row) => row.publishedAt === null && row.leaseToken === null)).toBe(true);
      const [{ count }] = await ds.query(
        `SELECT count(*)::int AS count FROM "shared"."outbox" WHERE "id" = ANY($1::uuid[])`,
        [batch.map((e) => e.eventId)],
      );
      expect(count).toBe(1200);
      expect(eventBus.publishCallCount).toBe(0);
    });

    it('rolls every row back with the transaction', async () => {
      const publisher = makePublisher(true);
      const batch = events(uuidv7(), 5);

      await expect(
        txManager.run(async () => {
          await publisher.publishMany(batch);
          throw new Error('force rollback');
        }),
      ).rejects.toThrow('force rollback');

      expect(await outboxRepo.find({ where: batch.map((e) => ({ id: e.eventId })) })).toEqual([]);
    });

    it('keeps one row for a repeated dedup key, so a retried fan-out sends nothing twice', async () => {
      const publisher = makePublisher(true);
      const batch = events(uuidv7(), 4);

      await txManager.run(() => publisher.publishMany(batch));
      await txManager.run(() => publisher.publishMany(batch));

      const [{ count }] = await ds.query(
        `SELECT count(*)::int AS count FROM "shared"."outbox" WHERE "id" = ANY($1::uuid[])`,
        [batch.map((e) => e.eventId)],
      );
      expect(count).toBe(4);
    });

    it('keeps one row when the same dedup key sits in two different chunks of one batch', async () => {
      const publisher = makePublisher(true);
      const batch = events(uuidv7(), 600);
      const repeated = [...batch, batch[0]!];

      await txManager.run(() => publisher.publishMany(repeated));

      const [{ count }] = await ds.query(
        `SELECT count(*)::int AS count FROM "shared"."outbox" WHERE "id" = ANY($1::uuid[])`,
        [batch.map((e) => e.eventId)],
      );
      expect(count).toBe(600);
    });

    it('refuses to run outside a transaction', async () => {
      const publisher = makePublisher(true);

      await expect(publisher.publishMany(events(uuidv7(), 2))).rejects.toThrow(
        OutboxPublishedOutsideTransactionError,
      );
    });

    it('is delivered by the sweep: rows nobody claimed inline are claimed and published', async () => {
      const publisher = makePublisher(true);
      const batch = events(uuidv7(), 6);
      await txManager.run(() => publisher.publishMany(batch));
      const relay = sweepRelayFor(batch);

      await relay.relay();

      const rows = await outboxRepo.find({ where: batch.map((e) => ({ id: e.eventId })) });
      expect(rows).toHaveLength(6);
      expect(rows.every((row) => row.publishedAt !== null)).toBe(true);
    });

    it('retries a row whose publication failed on the next sweep tick', async () => {
      const publisher = makePublisher(true);
      const batch = events(uuidv7(), 1);
      await txManager.run(() => publisher.publishMany(batch));
      const relay = sweepRelayFor(batch);
      const unpublished = () => outboxRepo.findOneByOrFail({ id: batch[0]!.eventId });
      eventBus.failNextPublish(new Error('pubsub unavailable'));

      await relay.relay();
      const afterFailure = await unpublished();
      await relay.relay();
      const afterRetry = await unpublished();

      expect(afterFailure.publishedAt).toBeNull();
      expect(afterFailure.leaseToken).toBeNull();
      expect(afterRetry.publishedAt).not.toBeNull();
    });
  });
});
