// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { TenantPurgeRootRequestedEventBuilder } from '../../../../test/builders/shared';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { createPlatformIntegrationApp } from '../../../../test/utils/platform-integration-app';

// Reaches the handler the way Pub/Sub does, through the subscription it registered, on the real
// Nest container: the handler unit spec builds the class by hand and cannot see how Nest wires its
// constructor (a subclass of `TenantPurgeParticipantHandler` needs an explicit `@Inject` on its
// use case, or the base class's `@Inject(EVENT_BUS)` takes its place).
describe('TenantPurgeRootRequestedPlatformHandler (integration — Nest wiring and real kit)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: InMemoryEventBus;
  const tenantId = uuidv7();
  const jobId = uuidv7();

  beforeAll(async () => {
    ({ app, ds, eventBus } = await createPlatformIntegrationApp({ withPurgeKit: true }));
    await ds.query(
      `INSERT INTO "billing"."tenant_purge_jobs" ("id", "tenant_id", "reason", "status", "requested_at")
       VALUES ($1, $2, 'OPERATOR_REQUEST', 'IN_PROGRESS', now())`,
      [jobId, tenantId],
    );
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM "shared"."tenant_purge_work" WHERE "tenant_id" = $1`, [tenantId]);
    await ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`, [tenantId]);
    await app.close();
  });

  it('runs its use case when the root event is delivered and publishes the completion', async () => {
    const subscription = eventBus.subscriptions.find(
      (entry) => entry.consumerName === 'purge-tenant-root-platform',
    );
    if (!subscription) throw new Error('the PLATFORM root handler did not subscribe');

    await subscription.handler(
      new TenantPurgeRootRequestedEventBuilder()
        .withTenantId(tenantId)
        .withPurgeJobId(jobId)
        .build(),
    );

    const completion = eventBus.published.find(
      (event): event is TenantPurgeContextCompleted =>
        event instanceof TenantPurgeContextCompleted && event.tenantId === tenantId,
    );
    expect(completion?.data).toMatchObject({ participant: 'PLATFORM', purgeJobId: jobId });
  });
});
