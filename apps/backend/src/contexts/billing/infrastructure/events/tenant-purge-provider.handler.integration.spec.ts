// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { TenantPurgeRequestedEventBuilder } from '../../../../test/builders/shared';
import type { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import {
  bindChargeToFakeProvider,
  deleteBillingTenantRows,
  seedBillingTenant,
  type SeededBillingTenant,
} from '../../../../test/utils/seed-billing-tenant';
import { FakeBillingProvider } from '../providers/fake-billing.provider';

// Delivers `TenantPurgeRequested` through the subscription the handler registered, on the real Nest
// container: a subclass of `TenantPurgeParticipantHandler` needs an explicit `@Inject` on its use
// case, or the base class's `@Inject(EVENT_BUS)` takes its place and the handler never reaches it.
describe('TenantPurgeProviderHandler (integration — Nest wiring, real kit and schema)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: RoutingInMemoryEventBus;
  let seeded: SeededBillingTenant;
  let providerChargeId: string;
  let fake: FakeBillingProvider;

  beforeAll(async () => {
    ({ app, ds, eventBus } = await createBillingIntegrationApp({ withBillingPurge: true }));
    fake = app.get(FakeBillingProvider, { strict: false });
    seeded = await seedBillingTenant(ds);
    providerChargeId = await bindChargeToFakeProvider(
      ds,
      fake,
      seeded.tenantId,
      seeded.chargeIds[1],
    );
  });

  afterAll(async () => {
    await deleteBillingTenantRows(ds, [seeded.tenantId]);
    await app.close();
  });

  it('cancels the open charge at the provider and publishes the PROVIDER completion when the event is delivered', async () => {
    await eventBus.publish(
      new TenantPurgeRequestedEventBuilder()
        .withTenantId(seeded.tenantId)
        .withPurgeJobId(seeded.jobId)
        .build(),
    );

    expect(fake.charges.get(providerChargeId)?.state).toBe('CANCELED');
    const completion = eventBus.published.find(
      (event): event is TenantPurgeContextCompleted =>
        event instanceof TenantPurgeContextCompleted &&
        event.tenantId === seeded.tenantId &&
        event.data.participant === 'PROVIDER',
    );
    expect(completion?.data).toMatchObject({
      purgeJobId: seeded.jobId,
      counts: { found: 1, cancelled: 1, paid: 0, unresolved: 0 },
    });
  });
});
