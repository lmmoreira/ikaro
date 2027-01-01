// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InMemoryTenantAccessPort } from '../../../../test/infrastructure/in-memory-tenant-access.port';
import { TenantJobRunner } from '../../../../shared/application/jobs/tenant-job-runner';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import { OutboxRelayService } from '../../../../shared/infrastructure/outbox/outbox-relay.service';
import { findOutboxRows } from '../../../../test/utils/outbox-rows';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { InMemoryTenantDirectoryPort } from '../../../../test/infrastructure/in-memory-tenant-directory.port';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryBookingCustomerPort } from '../../../../test/infrastructure/in-memory-booking-customer.port';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { AdminScheduleReminderJob } from './admin-schedule-reminder.job';

// TD24-S03: same real-outbox proof as booking-reminder.job.integration.spec.ts, for the second of
// the 3 cron jobs migrated in this story.
describe('AdminScheduleReminderJob (integration, TD24-S03 cron double-send fix)', () => {
  let ds: DataSource;
  let app: INestApplication;
  let txManager: ITransactionManager;
  let publisher: IOutboxPublisher;
  let relay: OutboxRelayService;

  const NOW_IN = new Date('2026-06-01T06:15:00.000Z');

  beforeAll(async () => {
    ({ app, ds } = await createBookingIntegrationApp({
      useRealOutbox: true,
      outboxConfig: { OUTBOX_INLINE_DISPATCH_ENABLED: false },
    }));
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    publisher = app.get<IOutboxPublisher>(OUTBOX_PUBLISHER);
    relay = app.get(OutboxRelayService, { strict: false });
  });

  afterAll(async () => {
    await app.close();
  });

  it('two overlapping runs for the same day → exactly one outbox row, relay delivers exactly one message', async () => {
    const tenantId = uuidv7();
    const directory = new InMemoryTenantDirectoryPort();
    directory.seed([{ id: tenantId, timezone: 'UTC' }]);

    const job = new AdminScheduleReminderJob(
      new TenantJobRunner(directory, new InMemoryTenantAccessPort()),
      new InMemoryBookingRepository(),
      new InMemoryBookingCustomerPort(),
      publisher,
      txManager,
    );

    // Genuinely concurrent — see booking-reminder.job.integration.spec.ts for why sequential
    // awaits would only prove retry dedup, not the overlapping-run race this test is named for.
    await Promise.all([job.run(NOW_IN), job.run(NOW_IN)]);

    const rows = await findOutboxRows(ds, {
      tenantIds: [tenantId],
      eventName: 'AdminDailyScheduleReminder',
    });
    expect(rows).toHaveLength(1);

    // Explicit row id (bypasses the sweep's grace window, which a freshly-inserted row wouldn't
    // clear yet) — this is the same call shape OutboxPublisher's own inline dispatch uses.
    await relay.relay([rows[0].id]);

    // Row's own DB state, not this call's local eventBus mock — see
    // booking-reminder.job.integration.spec.ts for why: the sweep scans the whole shared.outbox
    // table with no per-test scoping, and other spec files in this suite deliberately configure
    // OUTBOX_SWEEP_GRACE_SECONDS: 0 — if one of those sweeps claims and publishes this exact row
    // between insertion and this relay.relay() call, the atomic inline claim correctly returns
    // no row and this test's own eventBus.published would be a false-negative 0,
    // even though the row genuinely got published.
    const [publishedRow] = await findOutboxRows(ds, {
      tenantIds: [tenantId],
      eventName: 'AdminDailyScheduleReminder',
    });
    expect(publishedRow.id).toBe(rows[0].id);
    expect(publishedRow.publishedAt).not.toBeNull();
  });
});
