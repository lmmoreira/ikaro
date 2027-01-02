// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { TenantPurgeRequestedEventBuilder } from '../../../../test/builders/shared';
import type { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import {
  deleteBillingTenantRows,
  seedBillingTenant,
  snapshotBillingTenant,
  type SeededBillingTenant,
} from '../../../../test/utils/seed-billing-tenant';

// Delivers `TenantPurgeRequested` through the subscription the handler registered, on the real Nest
// container. The unit spec builds the class by hand and cannot see how Nest wires its constructor:
// a subclass of `TenantPurgeParticipantHandler` needs an explicit `@Inject` on its use case, or the
// base class's `@Inject(EVENT_BUS)` takes its place and the handler never reaches the use case.
describe('TenantPurgeBillingHandler (integration — Nest wiring, real kit and schema)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: RoutingInMemoryEventBus;
  let seeded: SeededBillingTenant;

  beforeAll(async () => {
    const created = await createBillingIntegrationApp({ withBillingPurge: true });
    ({ app, ds, eventBus } = created);
    seeded = await seedBillingTenant(ds);
  });

  afterAll(async () => {
    await deleteBillingTenantRows(ds, [seeded.tenantId]);
    await app.close();
  });

  it("anonymises the tenant's billing rows and publishes the BILLING completion when the event is delivered", async () => {
    expect((await snapshotBillingTenant(ds, seeded.tenantId)).registrations).toBe(1);

    await eventBus.publish(
      new TenantPurgeRequestedEventBuilder()
        .withTenantId(seeded.tenantId)
        .withPurgeJobId(seeded.jobId)
        .build(),
    );

    const after = await snapshotBillingTenant(ds, seeded.tenantId);
    expect(after.registrations).toBe(0);
    expect(after.account).toMatchObject({ tax_id: null, legal_name: null, billing_email: null });
    const completion = eventBus.published.find(
      (event): event is TenantPurgeContextCompleted =>
        event instanceof TenantPurgeContextCompleted && event.tenantId === seeded.tenantId,
    );
    expect(completion?.data).toMatchObject({
      participant: 'BILLING',
      purgeJobId: seeded.jobId,
      counts: { signup_registrations: 1, billing_accounts: 1, operator_audit: 2, charges: 2 },
    });
  });
});
