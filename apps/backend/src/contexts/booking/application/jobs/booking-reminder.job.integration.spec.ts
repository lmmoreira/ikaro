// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InMemoryTenantAccessPort } from '../../../../test/infrastructure/in-memory-tenant-access.port';
import { TenantJobRunner } from '../../../../shared/application/jobs/tenant-job-runner';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { OutboxRelayService } from '../../../../shared/infrastructure/outbox/outbox-relay.service';
import { findOutboxRows } from '../../../../test/utils/outbox-rows';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { InMemoryTenantDirectoryPort } from '../../../../test/infrastructure/in-memory-tenant-directory.port';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryBookingCustomerPort } from '../../../../test/infrastructure/in-memory-booking-customer.port';
import { BookingBuilder, BookingLineBuilder } from '../../../../test/builders/booking/index';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { BookingStatus } from '../../domain/booking.aggregate';
import { BookingReminderJob } from './booking-reminder.job';

// TD24-S03: proves the cron double-send fix through the REAL outbox (Postgres UNIQUE(dedup_key))
// instead of just asserting matching dedupKey values in-memory (booking-reminder.job.spec.ts
// already covers that at the domain level) — this is the mechanism that actually collapses two
// overlapping/retried job runs into one delivered message.
describe('BookingReminderJob (integration, TD24-S03 cron double-send fix)', () => {
  let ds: DataSource;
  let app: INestApplication;
  let txManager: ITransactionManager;
  let realPublisher: IOutboxPublisher;
  let relay: OutboxRelayService;
  let directory: InMemoryTenantDirectoryPort;
  let bookingRepo: InMemoryBookingRepository;
  let customerProfilePort: InMemoryBookingCustomerPort;

  const TOMORROW = new Date('2026-06-02T09:00:00.000Z');
  const NOW_IN = new Date('2026-06-01T06:15:00.000Z');

  beforeAll(async () => {
    ({ app, ds } = await createBookingIntegrationApp({
      useRealOutbox: true,
      outboxConfig: { OUTBOX_INLINE_DISPATCH_ENABLED: false },
    }));
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    realPublisher = app.get<IOutboxPublisher>(OUTBOX_PUBLISHER);
    relay = app.get(OutboxRelayService, { strict: false });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    directory = new InMemoryTenantDirectoryPort();
    bookingRepo = new InMemoryBookingRepository();
    customerProfilePort = new InMemoryBookingCustomerPort();
  });

  it('two overlapping runs for the same day → exactly one outbox row, relay delivers exactly one message', async () => {
    const tenantId = uuidv7();
    directory.seed([{ id: tenantId, timezone: 'UTC' }]);
    const booking = new BookingBuilder()
      .withTenantId(tenantId)
      .withStatus(BookingStatus.APPROVED)
      .withScheduledAt(TOMORROW)
      .withLines([new BookingLineBuilder().build()])
      .build();
    await bookingRepo.save(booking);

    const job = new BookingReminderJob(
      new TenantJobRunner(directory, new InMemoryTenantAccessPort()),
      bookingRepo,
      customerProfilePort,
      realPublisher,
      txManager,
    );

    // Genuinely concurrent, not sequential — both transactions race for the same dedup_key row,
    // which is what "overlapping" actually means (a sequential await pair would only prove retry
    // dedup after the first run's transaction already committed).
    await Promise.all([job.run(NOW_IN), job.run(NOW_IN)]);

    const rows = await findOutboxRows(ds, {
      tenantIds: [tenantId],
      eventName: 'BookingReminderDue',
    });
    expect(rows).toHaveLength(1);

    // Explicit row id (bypasses the sweep's grace window, which a freshly-inserted row wouldn't
    // clear yet) — this is the same call shape OutboxPublisher's own inline dispatch uses.
    await relay.relay([rows[0].id]);

    // Row's own DB state, not this call's local eventBus mock (outbox-relay.service.integration.spec.ts's
    // "SKIP LOCKED" test documents why: the sweep scans the whole shared.outbox table with no
    // per-test scoping, and other spec files in this suite deliberately configure
    // OUTBOX_SWEEP_GRACE_SECONDS: 0 — if one of those sweeps claims and publishes this exact row
    // between insertion and this relay.relay() call, the atomic inline claim correctly returns
    // no row and this test's own eventBus.published would be a false-negative 0,
    // even though the row genuinely got published — which is the only invariant this assertion
    // needs to prove (exactly-once delivery of the deduplicated row is covered separately by the
    // toHaveLength(1) row-count assertion above plus the SKIP LOCKED dedup test).
    const [publishedRow] = await findOutboxRows(ds, {
      tenantIds: [tenantId],
      eventName: 'BookingReminderDue',
    });
    expect(publishedRow.id).toBe(rows[0].id);
    expect(publishedRow.publishedAt).not.toBeNull();
  });

  it('mid-run crash on one tenant leaves the other tenant unaffected; re-run completes only the crashed tenant, no duplicate for the one that already committed', async () => {
    const healthyTenantId = uuidv7();
    const crashingTenantId = uuidv7();
    directory.seed([
      { id: healthyTenantId, timezone: 'UTC' },
      { id: crashingTenantId, timezone: 'UTC' },
    ]);
    const healthyBooking = new BookingBuilder()
      .withTenantId(healthyTenantId)
      .withStatus(BookingStatus.APPROVED)
      .withScheduledAt(TOMORROW)
      .withLines([new BookingLineBuilder().build()])
      .build();
    const crashingBooking = new BookingBuilder()
      .withTenantId(crashingTenantId)
      .withStatus(BookingStatus.APPROVED)
      .withScheduledAt(TOMORROW)
      .withLines([new BookingLineBuilder().build()])
      .build();
    await bookingRepo.save(healthyBooking);
    await bookingRepo.save(crashingBooking);

    // Fails only the crashing tenant's publish — its whole per-tenant transaction rolls back,
    // while the healthy tenant's own (independent) transaction has already committed.
    const crashingPublisher: IOutboxPublisher = {
      publish: (event) => {
        if (event.tenantId === crashingTenantId) {
          return Promise.reject(new Error('simulated mid-run crash'));
        }
        return realPublisher.publish(event);
      },
    };

    const crashingJob = new BookingReminderJob(
      new TenantJobRunner(directory, new InMemoryTenantAccessPort()),
      bookingRepo,
      customerProfilePort,
      crashingPublisher,
      txManager,
    );

    // The healthy tenant is iterated first (insertion order) and commits; the crashing tenant's
    // transaction rolls back and run() fails after every tenant was tried, naming the tenant, so the
    // trigger message is redelivered.
    await expect(crashingJob.run(NOW_IN)).rejects.toThrow(
      `Booking reminder failed for tenant(s): ${crashingTenantId}`,
    );

    const rowsAfterCrash = await findOutboxRows(ds);
    const healthyRowsAfterCrash = rowsAfterCrash.filter((r) => r.tenantId === healthyTenantId);
    const crashingRowsAfterCrash = rowsAfterCrash.filter((r) => r.tenantId === crashingTenantId);
    expect(healthyRowsAfterCrash).toHaveLength(1);
    expect(crashingRowsAfterCrash).toHaveLength(0);

    // Re-run with a working publisher: the healthy tenant's fact is a no-op conflict (same
    // dedupKey), the crashing tenant's fact is completed — no duplicate, no dropped remainder.
    const retryJob = new BookingReminderJob(
      new TenantJobRunner(directory, new InMemoryTenantAccessPort()),
      bookingRepo,
      customerProfilePort,
      realPublisher,
      txManager,
    );
    await retryJob.run(NOW_IN);

    const rowsAfterRetry = await findOutboxRows(ds);
    const healthyRowsAfterRetry = rowsAfterRetry.filter((r) => r.tenantId === healthyTenantId);
    const crashingRowsAfterRetry = rowsAfterRetry.filter((r) => r.tenantId === crashingTenantId);
    expect(healthyRowsAfterRetry).toHaveLength(1);
    expect(crashingRowsAfterRetry).toHaveLength(1);
  });
});
