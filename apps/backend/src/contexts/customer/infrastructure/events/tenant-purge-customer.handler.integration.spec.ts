// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { TenantPurgeRequestedEventBuilder } from '../../../../test/builders/shared';
import { createCustomerIntegrationApp } from '../../../../test/utils/customer-integration-app';
import {
  countCustomers,
  deleteCustomerTenantRows,
  deletePurgeRows,
  seedCustomers,
  seedPurgeJob,
} from '../../../../test/utils/seed-customer-tenant';
import type { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';

// Delivers `TenantPurgeRequested` through the subscription the handler registered, on the real Nest
// container. The unit spec builds the class by hand and cannot see how Nest wires its constructor:
// a subclass of `TenantPurgeParticipantHandler` needs an explicit `@Inject` on its use case, or the
// base class's `@Inject(EVENT_BUS)` takes its place and the handler never reaches the use case.
describe('TenantPurgeCustomerHandler (integration — Nest wiring, real kit and schema)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: RoutingInMemoryEventBus;
  const tenantId = uuidv7();
  let jobId: string;

  beforeAll(async () => {
    const created = await createCustomerIntegrationApp({ withPurgeKit: true });
    ({ app, ds } = created);
    eventBus = created.eventBus as RoutingInMemoryEventBus;
    await seedCustomers(ds, tenantId, 3);
    jobId = await seedPurgeJob(ds, tenantId);
  });

  afterAll(async () => {
    await deletePurgeRows(ds, [tenantId]);
    await deleteCustomerTenantRows(ds, [tenantId]);
    await app.close();
  });

  it("erases the tenant's customers and publishes the CUSTOMER completion when the event is delivered", async () => {
    expect(await countCustomers(ds, tenantId)).toBe(3);

    await eventBus.publish(
      new TenantPurgeRequestedEventBuilder().withTenantId(tenantId).withPurgeJobId(jobId).build(),
    );

    expect(await countCustomers(ds, tenantId)).toBe(0);
    const completion = eventBus.published.find(
      (event): event is TenantPurgeContextCompleted =>
        event instanceof TenantPurgeContextCompleted && event.tenantId === tenantId,
    );
    expect(completion?.data).toMatchObject({
      participant: 'CUSTOMER',
      purgeJobId: jobId,
      counts: { customers: 3 },
    });
  });
});
