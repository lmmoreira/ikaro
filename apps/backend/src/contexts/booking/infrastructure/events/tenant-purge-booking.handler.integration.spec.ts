// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { TenantPurgeRequestedEventBuilder } from '../../../../test/builders/shared';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import {
  countBookingRows,
  deleteBookingTenantRows,
  seedBookingTenant,
} from '../../../../test/utils/seed-booking-tenant';
import type { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';

// Delivers `TenantPurgeRequested` through the subscription the handler registered, on the real Nest
// container. The unit spec builds the class by hand and cannot see how Nest wires its constructor:
// a subclass of `TenantPurgeParticipantHandler` needs an explicit `@Inject` on its use case, or the
// base class's `@Inject(EVENT_BUS)` takes its place and the handler never reaches the use case.
describe('TenantPurgeBookingHandler (integration — Nest wiring, real kit and schema)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: RoutingInMemoryEventBus;
  const tenantId = uuidv7();
  const jobId = uuidv7();

  beforeAll(async () => {
    ({ app, ds, eventBus } = await createBookingIntegrationApp({ withPurgeKit: true }));
    await seedBookingTenant(ds, tenantId);
    await ds.query(
      `INSERT INTO "billing"."tenant_purge_jobs" ("id", "tenant_id", "reason", "status", "requested_at")
       VALUES ($1, $2, 'OPERATOR_REQUEST', 'IN_PROGRESS', now())`,
      [jobId, tenantId],
    );
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM "shared"."tenant_purge_work" WHERE "tenant_id" = $1`, [tenantId]);
    await ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`, [tenantId]);
    await deleteBookingTenantRows(ds, [tenantId]);
    await app.close();
  });

  it("erases the tenant's booking data and publishes the BOOKING completion when the event is delivered", async () => {
    expect((await countBookingRows(ds, tenantId)).bookings).toBeGreaterThan(0);

    await eventBus.publish(
      new TenantPurgeRequestedEventBuilder().withTenantId(tenantId).withPurgeJobId(jobId).build(),
    );

    const left = await countBookingRows(ds, tenantId);
    expect(Object.values(left).every((rows) => rows === 0)).toBe(true);
    const completion = eventBus.published.find(
      (event): event is TenantPurgeContextCompleted =>
        event instanceof TenantPurgeContextCompleted && event.tenantId === tenantId,
    );
    expect(completion?.data).toMatchObject({ participant: 'BOOKING', purgeJobId: jobId });
  });
});
