// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantPurgeRequested } from '../../../../shared/purge/events/tenant-purge-requested.event';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { STORAGE_SERVICE, IStorageService } from '../../../../shared/ports/storage.service.port';
import { TenantPurgeRequestedEventBuilder } from '../../../../test/builders/shared';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { createPlatformIntegrationApp } from '../../../../test/utils/platform-integration-app';
import { tenantStoragePrefixes } from '../../domain/tenant-storage-prefixes';

// The STORAGE participant end to end (UC-132, M27-S05): the real purge kit over the real database
// and the real GcsSignedUrlAdapter over the real GCS emulator (hence `gcs` in the file name: the
// `integration-gcs` project). The handler is reached the way Pub/Sub reaches it, through the
// subscription it registered on the bus.

describe('TenantPurgeStorageHandler (integration — real kit and real GCS emulator)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: InMemoryEventBus;
  let storage: IStorageService;
  const seededTenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds, eventBus } = await createPlatformIntegrationApp({
      withPurgeKit: true,
      useRealStorage: true,
    }));
    storage = app.get(STORAGE_SERVICE);
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM "shared"."tenant_purge_work" WHERE "tenant_id" = ANY($1::uuid[])`, [
      seededTenantIds,
    ]);
    await ds.query(
      `DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1::uuid[])`,
      [seededTenantIds],
    );
    for (const tenantId of seededTenantIds) {
      for (const { prefix, bucket } of tenantStoragePrefixes(tenantId)) {
        await storage.deletePrefix(prefix, bucket, 1000);
      }
    }
    await app.close();
  });

  beforeEach(() => {
    eventBus.published.length = 0;
  });

  async function put(path: string, bucket: 'private' | 'public'): Promise<void> {
    const { signedUrl } = await storage.generateWriteSignedUrl(path, 'text/plain', bucket);
    const res = await fetch(signedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      body: 'x',
    });
    expect(res.status).toBe(200);
  }

  async function seedTenant(): Promise<{ tenantId: string; jobId: string; paths: string[] }> {
    const tenantId = uuidv7();
    seededTenantIds.push(tenantId);
    const jobId = uuidv7();
    await ds.query(
      `INSERT INTO "billing"."tenant_purge_jobs" ("id", "tenant_id", "reason", "status", "requested_at")
       VALUES ($1, $2, 'OPERATOR_REQUEST', 'IN_PROGRESS', now())`,
      [jobId, tenantId],
    );
    const placed: Array<[string, 'private' | 'public']> = [
      [`tenants/${tenantId}/bookings/b1/photo.txt`, 'private'],
      [`tenants/${tenantId}/bookings/b2/photo.txt`, 'private'],
      [`tenants/${tenantId}/hotsite/hero.txt`, 'public'],
      [`tmp/${tenantId}/upload.txt`, 'private'],
    ];
    for (const [path, bucket] of placed) await put(path, bucket);
    return { tenantId, jobId, paths: placed.map(([path]) => path) };
  }

  /** The envelope as Pub/Sub hands it to a handler: parsed JSON, not the class instance. */
  function envelope(tenantId: string, jobId: string): TenantPurgeRequested {
    const event = new TenantPurgeRequestedEventBuilder()
      .withTenantId(tenantId)
      .withPurgeJobId(jobId)
      .build();
    return JSON.parse(JSON.stringify(event)) as TenantPurgeRequested;
  }

  async function deliver(event: TenantPurgeRequested): Promise<void> {
    const subscription = eventBus.subscriptions.find(
      (entry) => entry.consumerName === 'purge-tenant-storage',
    );
    if (!subscription) throw new Error('the STORAGE handler did not subscribe');
    await subscription.handler(event);
  }

  function completionsFor(tenantId: string): TenantPurgeContextCompleted[] {
    return eventBus.published.filter(
      (event): event is TenantPurgeContextCompleted =>
        event instanceof TenantPurgeContextCompleted && event.tenantId === tenantId,
    );
  }

  it('erases the tenant from both buckets and tmp/, reports the counts and leaves tenant B untouched', async () => {
    const a = await seedTenant();
    const b = await seedTenant();

    await deliver(envelope(a.tenantId, a.jobId));

    await expect(storage.exists(a.paths[0], 'private')).resolves.toBe(false);
    await expect(storage.exists(a.paths[1], 'private')).resolves.toBe(false);
    await expect(storage.exists(a.paths[2], 'public')).resolves.toBe(false);
    await expect(storage.exists(a.paths[3], 'private')).resolves.toBe(false);
    await expect(storage.exists(b.paths[0], 'private')).resolves.toBe(true);
    await expect(storage.exists(b.paths[2], 'public')).resolves.toBe(true);
    await expect(storage.exists(b.paths[3], 'private')).resolves.toBe(true);
    const [completion] = completionsFor(a.tenantId);
    expect(completion?.data).toMatchObject({
      participant: 'STORAGE',
      purgeJobId: a.jobId,
      counts: { gcs_private_tenants: 2, gcs_public_tenants: 1, gcs_private_tmp: 1 },
    });
  });

  it('re-emits the original counts on a second delivery without touching storage', async () => {
    const a = await seedTenant();
    const delivery = envelope(a.tenantId, a.jobId);
    await deliver(delivery);
    // A write after the step completed: a replay must not look at storage, so it survives.
    await put(`tenants/${a.tenantId}/bookings/late.txt`, 'private');

    await deliver(delivery);

    const completions = completionsFor(a.tenantId);
    expect(completions).toHaveLength(2);
    expect(completions[1]?.data.counts).toEqual(completions[0]?.data.counts);
    expect(completions[1]?.eventId).not.toBe(completions[0]?.eventId);
    await expect(
      storage.exists(`tenants/${a.tenantId}/bookings/late.txt`, 'private'),
    ).resolves.toBe(true);
  });
});
