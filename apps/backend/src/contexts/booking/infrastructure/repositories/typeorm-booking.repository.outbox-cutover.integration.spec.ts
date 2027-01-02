// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  BookingBuilder,
  BookingLineBuilder,
  ServiceEntityBuilder,
} from '../../../../test/builders/booking/index';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { OutboxRelayService } from '../../../../shared/infrastructure/outbox/outbox-relay.service';
import { EVENT_BUS_TRANSPORT } from '../../../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTenantSettingsPort } from '../../../../test/infrastructure/in-memory-tenant-settings.port';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  deleteOutboxRows,
  findOutboxRows,
  OutboxRowView,
} from '../../../../test/utils/outbox-rows';
import { OutboxPublisher } from '../../../../shared/infrastructure/outbox/outbox-publisher';
import { Booking } from '../../domain/booking.aggregate';
import { BookingEntity } from '../entities/booking.entity';
import { BookingAttendeeEntity } from '../entities/booking-attendee.entity';
import { BookingLineEntity } from '../entities/booking-line.entity';
import { BookingLineResourceAssignmentEntity } from '../entities/booking-line-resource-assignment.entity';
import { ServiceEntity } from '../entities/service.entity';
import { TypeOrmBookingRepository } from './typeorm-booking.repository';
import { BookingStatusTransitionEntity } from '../entities/booking-status-transition.entity';
import { TypeOrmBookingStatusTransitionRepository } from './typeorm-booking-status-transition.repository';

// TD24-S02 — proves the cutover wiring (repo.save() → drainDomainEvents() → OutboxPublisher)
// carries the same delivery guarantees S01 already proved at the OutboxPublisher/OutboxRelayService
// level, but starting from a real aggregate + real repository instead of a synthetic StubEvent —
// this is TD08 AUD-003's executable spec for the booking cutover specifically.
describe('Booking → Outbox cutover (integration, TD24-S02)', () => {
  let dataSource: DataSource;
  const apps: INestApplication[] = [];
  let settingsPort: InMemoryTenantSettingsPort;
  const TENANT_ID = uuidv7();
  const SERVICE_ID = uuidv7();
  const STAFF_ID = '20000000-0000-4000-8000-000000009001';
  const CORRELATION_ID = uuidv7();

  beforeAll(async () => {
    ({ ds: dataSource } = await bootApp());
    settingsPort = new InMemoryTenantSettingsPort();

    const svc = new ServiceEntityBuilder().withId(SERVICE_ID).withTenantId(TENANT_ID).build();
    await dataSource.getRepository(ServiceEntity).save(svc);
  });

  beforeEach(async () => {
    await dataSource.getRepository(BookingStatusTransitionEntity).delete({ tenantId: TENANT_ID });
    await dataSource.getRepository(BookingLineEntity).delete({ tenantId: TENANT_ID });
    await dataSource.getRepository(BookingEntity).delete({ tenantId: TENANT_ID });
    await deleteOutboxRows(dataSource, [TENANT_ID]);
  });

  afterAll(async () => {
    for (const app of apps) await app.close();
  });

  // The real outbox publisher and relay come from a booted app. The bus the relay publishes to is
  // this spec's own InMemoryEventBus (an EVENT_BUS_TRANSPORT override), because the specs below
  // need its `failNextPublish`, `publishAttempts` and `onPublish`; its `subscribe` only records, so
  // no real handler reacts to the rows these tests publish. The inline-dispatch setting is read
  // when the app boots, so a test that needs it on boots its own app.
  async function bootApp(
    eventBus: InMemoryEventBus = new InMemoryEventBus(),
    outboxConfig: Readonly<Record<string, string | number | boolean>> = {},
  ): Promise<{ ds: DataSource; relay: OutboxRelayService; publisher: OutboxPublisher }> {
    const { app, ds } = await createBookingIntegrationApp({
      useRealOutbox: true,
      outboxConfig: { OUTBOX_INLINE_DISPATCH_ENABLED: false, ...outboxConfig },
      overrideProviders: [{ provide: EVENT_BUS_TRANSPORT, useValue: eventBus }],
    });
    apps.push(app);
    return {
      ds,
      relay: app.get(OutboxRelayService, { strict: false }),
      publisher: app.get<OutboxPublisher>(OUTBOX_PUBLISHER),
    };
  }

  async function outboxRow(id: string): Promise<OutboxRowView | undefined> {
    return (await findOutboxRows(dataSource, { tenantIds: [TENANT_ID] })).find(
      (row) => row.id === id,
    );
  }

  function makeRepo(outboxPublisher: OutboxPublisher): TypeOrmBookingRepository {
    return new TypeOrmBookingRepository(
      dataSource.getRepository(BookingEntity),
      dataSource.getRepository(BookingLineEntity),
      dataSource.getRepository(BookingAttendeeEntity),
      dataSource.getRepository(BookingLineResourceAssignmentEntity),
      settingsPort,
      outboxPublisher,
      new TypeOrmBookingStatusTransitionRepository(
        dataSource.getRepository(BookingStatusTransitionEntity),
      ),
    );
  }

  // A BookingBuilder aggregate is built via Booking.reconstitute() — no domain events pending —
  // so this seed save drains nothing. The real event under test comes from .approve() below.
  async function seedPendingBooking(repo: TypeOrmBookingRepository): Promise<Booking> {
    const booking = new BookingBuilder()
      .withTenantId(TENANT_ID)
      .withLines([
        new BookingLineBuilder().withTenantId(TENANT_ID).withServiceId(SERVICE_ID).build(),
      ])
      .build();
    await repo.save(booking);
    return booking;
  }

  it('crash-between-commit-and-publish: inline dispatch disabled → row unpublished, no Pub/Sub message; relay then delivers exactly one message', async () => {
    const eventBus = new InMemoryEventBus();
    const { relay, publisher } = await bootApp(eventBus);
    const repo = makeRepo(publisher);

    const booking = await seedPendingBooking(repo);
    booking.approve({ type: 'STAFF', id: STAFF_ID }, CORRELATION_ID);
    const pendingEventId = booking.domainEvents[0].eventId;
    await repo.save(booking);

    const rowAfterCommit = await outboxRow(pendingEventId);
    expect(rowAfterCommit).toBeDefined();
    expect(rowAfterCommit!.publishedAt).toBeNull();
    expect(eventBus.publishCallCount).toBe(0);

    await relay.relay([pendingEventId]);

    const rowAfterRelay = await outboxRow(pendingEventId);
    expect(rowAfterRelay!.publishedAt).not.toBeNull();
    expect(eventBus.publishCallCount).toBe(1);
  });

  it('inline publish failure: booking approval still succeeds; row stays unpublished; the sweep retries and delivers', async () => {
    const eventBus = new InMemoryEventBus();
    eventBus.failNextPublish(new Error('pubsub down'));
    const { relay, publisher } = await bootApp(eventBus, {
      OUTBOX_INLINE_DISPATCH_ENABLED: true,
      OUTBOX_SWEEP_GRACE_SECONDS: 0,
    });
    const repo = makeRepo(publisher);

    const booking = await seedPendingBooking(repo);
    booking.approve({ type: 'STAFF', id: STAFF_ID }, CORRELATION_ID);
    const pendingEventId = booking.domainEvents[0].eventId;

    // Inline dispatch error is swallowed inside the after-commit callback — save() (standing in
    // for the use case's own txManager.run()) resolves normally despite the failed publish.
    await expect(repo.save(booking)).resolves.toBeUndefined();

    const rowAfterInline = await outboxRow(pendingEventId);
    expect(rowAfterInline!.publishedAt).toBeNull();
    expect(eventBus.publishCallCount).toBe(1);

    // The scheduled sweep (no rowIds — SKIP LOCKED claim + grace window), not the targeted
    // inline-dispatch path, is what's under test here per this test's own name. The sweep scans
    // the whole shared.outbox table with no per-test scoping, so filter this call count by this
    // row's own eventId rather than asserting an aggregate total — an unrelated leftover row from
    // another concurrently-running test file (same shared Testcontainers Postgres instance) can
    // legitimately add extra calls without indicating a bug here (same caveat documented in
    // outbox-relay.service.integration.spec.ts's own sweep tests).
    await relay.relay();

    const rowAfterRetry = await outboxRow(pendingEventId);
    expect(rowAfterRetry!.publishedAt).not.toBeNull();
    const callsForThisEvent = eventBus.publishAttempts.filter(
      (event) => event.eventId === pendingEventId,
    );
    expect(callsForThisEvent).toHaveLength(2); // 1 failed inline attempt + 1 successful sweep retry
  });

  it('two concurrent sweeps on the same booking-approval row (SKIP LOCKED) → exactly one Pub/Sub publish', async () => {
    const publishedEventIds: string[] = [];
    const eventBus = new InMemoryEventBus();
    eventBus.onPublish = (event) => {
      publishedEventIds.push(event.eventId);
    };
    const { relay, publisher } = await bootApp(eventBus, {
      OUTBOX_SWEEP_GRACE_SECONDS: 0,
    });
    const repo = makeRepo(publisher);

    const booking = await seedPendingBooking(repo);
    booking.approve({ type: 'STAFF', id: STAFF_ID }, CORRELATION_ID);
    const pendingEventId = booking.domainEvents[0].eventId;
    await repo.save(booking); // inline disabled — row stays unpublished after this commit

    await Promise.all([relay.relay(), relay.relay()]);

    const row = await outboxRow(pendingEventId);
    expect(row!.publishedAt).not.toBeNull();
    expect(publishedEventIds.filter((id) => id === pendingEventId)).toHaveLength(1);
  });
});
