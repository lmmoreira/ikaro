// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { TenantPurgeRequestedEventBuilder } from '../../../../test/builders/shared';
import { createLoyaltyIntegrationApp } from '../../../../test/utils/loyalty-integration-app';
import {
  countLoyalty,
  deleteLoyaltyTenantRows,
  deletePurgeRows,
  seedLoyalty,
  seedPurgeJob,
} from '../../../../test/utils/seed-loyalty-tenant';
import type { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';

// Delivers `TenantPurgeRequested` through the subscription the handler registered, on the real Nest
// container. The unit spec builds the class by hand and cannot see how Nest wires its constructor:
// a subclass of `TenantPurgeParticipantHandler` needs an explicit `@Inject` on its use case, or the
// base class's `@Inject(EVENT_BUS)` takes its place and the handler never reaches the use case.
describe('TenantPurgeLoyaltyHandler (integration — Nest wiring, real kit and schema)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: RoutingInMemoryEventBus;
  const tenantId = uuidv7();
  let jobId: string;

  beforeAll(async () => {
    ({ app, ds, eventBus } = await createLoyaltyIntegrationApp({ withPurgeKit: true }));
    await seedLoyalty(ds, tenantId, { entries: 3, expiryLogs: 2, redemptions: 2, balances: 1 });
    jobId = await seedPurgeJob(ds, tenantId);
  });

  afterAll(async () => {
    await deletePurgeRows(ds, [tenantId]);
    await deleteLoyaltyTenantRows(ds, [tenantId]);
    await app.close();
  });

  it("erases the tenant's loyalty data and publishes the LOYALTY completion when the event is delivered", async () => {
    expect(await countLoyalty(ds, tenantId)).toEqual({
      balance_expiry_log: 2,
      loyalty_redemptions: 2,
      loyalty_entries: 3,
      loyalty_balances: 1,
    });

    await eventBus.publish(
      new TenantPurgeRequestedEventBuilder().withTenantId(tenantId).withPurgeJobId(jobId).build(),
    );

    expect(await countLoyalty(ds, tenantId)).toEqual({
      balance_expiry_log: 0,
      loyalty_redemptions: 0,
      loyalty_entries: 0,
      loyalty_balances: 0,
    });
    const completion = eventBus.published.find(
      (event): event is TenantPurgeContextCompleted =>
        event instanceof TenantPurgeContextCompleted && event.tenantId === tenantId,
    );
    expect(completion?.data).toMatchObject({
      participant: 'LOYALTY',
      purgeJobId: jobId,
      counts: {
        balance_expiry_log: 2,
        loyalty_redemptions: 2,
        loyalty_entries: 3,
        loyalty_balances: 1,
      },
    });
  });
});
