import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenantUploadService } from '../../application/services/tenant-upload.service';
import { TenantPurgingError } from '../../domain/tenant-admission.errors';
import { uuidv7 } from '../../domain/uuid-v7';
import { STORAGE_SERVICE } from '../../ports/storage.service.port';
import { TENANT_ACCESS_PORT } from '../../ports/tenant-access.port';
import {
  TENANT_WRITE_LOCK_PORT,
  type TenantWriteLockPort,
} from '../../ports/tenant-write-lock.port';
import {
  TRANSACTION_MANAGER,
  type ITransactionManager,
} from '../../ports/transaction-manager.port';
import { TENANT_STORAGE_OPERATION_REPOSITORY } from '../../ports/tenant-storage-operation-repository.port';
import type { ITenantStorageOperationRepository } from '../../ports/tenant-storage-operation-repository.port';
import { InMemoryStorageService } from '../../../test/infrastructure/in-memory-storage.service';
import { InMemoryTenantAccessPort } from '../../../test/infrastructure/in-memory-tenant-access.port';
import { createBookingIntegrationApp } from '../../../test/utils/booking-integration-app';
import {
  databaseNow,
  holdTransaction,
  waitForBlockedLock,
} from '../../../test/utils/booking-lock-race-world';

// The upload boundary of M27-S03c against real Postgres: the reservation is recorded under the
// tenant write fence, and a purge that holds the fence first leaves nothing behind. Each scenario
// uses a tenant of its own.
describe('tenant upload reservation (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let uploads: TenantUploadService;
  let storage: InMemoryStorageService;
  let operations: ITenantStorageOperationRepository;
  let access: InMemoryTenantAccessPort;
  let lock: TenantWriteLockPort;
  let txManager: ITransactionManager;

  beforeAll(async () => {
    ({ app, ds } = await createBookingIntegrationApp());
    uploads = app.get(TenantUploadService);
    storage = app.get<InMemoryStorageService>(STORAGE_SERVICE);
    operations = app.get(TENANT_STORAGE_OPERATION_REPOSITORY);
    access = app.get(TENANT_ACCESS_PORT);
    lock = app.get(TENANT_WRITE_LOCK_PORT);
    txManager = app.get(TRANSACTION_MANAGER);
  });

  afterAll(async () => {
    await app.close();
  });

  const rows = (tenantId: string) =>
    ds.query<Array<{ status: string; generation: string | null; storage_path: string }>>(
      `SELECT status, generation, storage_path FROM shared.tenant_storage_operations WHERE tenant_id = $1 ORDER BY storage_path`,
      [tenantId],
    );

  it('records a READY reservation with the placeholder generation and binds the PUT to it', async () => {
    const tenantId = uuidv7();
    const storagePath = `tmp/${tenantId}/u1/photo.jpg`;

    const result = await uploads.issueWriteUrl({
      tenantId,
      storagePath,
      contentType: 'image/jpeg',
    });

    const [row] = await rows(tenantId);
    expect(row).toMatchObject({ status: 'READY', storage_path: storagePath });
    expect(row.generation).toMatch(/^[1-9]\d*$/);
    expect(result.requiredHeaders['x-goog-if-generation-match']).toBe(row.generation);
  });

  it('capability_issuance_racing_the_fence: a purge holding the fence first refuses the reservation and leaves no row, placeholder or URL', async () => {
    const tenantId = uuidv7();
    const storagePath = `tmp/${tenantId}/u1/photo.jpg`;
    const placeholdersBefore = storage.placeholders.length;
    const held = await holdTransaction({ txManager }, () => lock.lockExclusive(tenantId));
    try {
      const since = await databaseNow(ds);
      const issued = uploads
        .issueWriteUrl({ tenantId, storagePath, contentType: 'image/jpeg' })
        .catch((error: unknown) => error);
      await Promise.race([
        waitForBlockedLock(ds, 'advisory', since),
        issued.then(() => {
          throw new Error('the reservation ran without waiting for the purge request');
        }),
      ]);

      access.seedPurgeFlagOnly(tenantId);
      await held.release();

      expect(await issued).toBeInstanceOf(TenantPurgingError);
      expect(await rows(tenantId)).toEqual([]);
      expect(storage.placeholders.length).toBe(placeholdersBefore);
    } finally {
      await held.release();
    }
  });

  it('a path reserved twice is rejected by the database, so a second URL can never reuse a generation', async () => {
    const tenantId = uuidv7();
    const storagePath = `tmp/${tenantId}/u1/photo.jpg`;
    await uploads.issueWriteUrl({ tenantId, storagePath, contentType: 'image/jpeg' });

    await expect(
      uploads.issueWriteUrl({ tenantId, storagePath, contentType: 'image/jpeg' }),
    ).rejects.toThrow();
    expect(await rows(tenantId)).toHaveLength(1);
  });

  it("reservation_cleanup: the next reservation removes only this tenant's expired rows", async () => {
    const tenantId = uuidv7();
    const otherTenant = uuidv7();
    const old = `tmp/${tenantId}/old/a.jpg`;
    const otherOld = `tmp/${otherTenant}/old/a.jpg`;
    await ds.query(
      `INSERT INTO shared.tenant_storage_operations (tenant_id, id, storage_path, bucket, status, generation, expires_at)
       VALUES ($1, $2, $3, 'private', 'READY', '5', now() - interval '1 hour'),
              ($4, $5, $6, 'private', 'READY', '6', now() - interval '1 hour')`,
      [tenantId, uuidv7(), old, otherTenant, uuidv7(), otherOld],
    );

    await uploads.issueWriteUrl({
      tenantId,
      storagePath: `tmp/${tenantId}/new/b.jpg`,
      contentType: 'image/jpeg',
    });

    expect((await rows(tenantId)).map((row) => row.storage_path)).toEqual([
      `tmp/${tenantId}/new/b.jpg`,
    ]);
    expect(await rows(otherTenant)).toHaveLength(1);
  });

  it('pending_operation_settles_copy_and_promotion: a PROMOTING row stays outstanding whatever its age until settled', async () => {
    const tenantId = uuidv7();
    const path = `tmp/${tenantId}/u1/photo.jpg`;
    await uploads.issueWriteUrl({ tenantId, storagePath: path, contentType: 'image/jpeg' });

    await operations.beginPromotions(
      tenantId,
      [{ storagePath: path, generation: '7' }],
      new Date(),
    );

    const [row] = await rows(tenantId);
    expect(row).toMatchObject({ status: 'PROMOTING', generation: '7' });
    const aDayLater = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await expect(operations.countOutstanding(tenantId, aDayLater)).resolves.toBe(1);

    await operations.settle(tenantId, path);
    expect(await rows(tenantId)).toEqual([]);
    await expect(operations.countOutstanding(tenantId, aDayLater)).resolves.toBe(0);
  });

  it('beginPromotions records an upload that has no reservation (signed before tracking existed)', async () => {
    const tenantId = uuidv7();
    const path = `tmp/${tenantId}/legacy/photo.jpg`;

    await operations.beginPromotions(
      tenantId,
      [{ storagePath: path, generation: '3' }],
      new Date(),
    );
    await operations.beginPromotions(
      tenantId,
      [{ storagePath: path, generation: '3' }],
      new Date(),
    );

    expect(await rows(tenantId)).toEqual([
      expect.objectContaining({ storage_path: path, status: 'PROMOTING' }),
    ]);
  });

  it('a stalled RESERVED row is not deleted as expired and still counts', async () => {
    const tenantId = uuidv7();
    await ds.query(
      `INSERT INTO shared.tenant_storage_operations (tenant_id, id, storage_path, bucket, status, generation, expires_at)
       VALUES ($1, $2, $3, 'private', 'RESERVED', NULL, now() - interval '1 hour')`,
      [tenantId, uuidv7(), `tmp/${tenantId}/stalled/a.jpg`],
    );

    await uploads.issueWriteUrl({
      tenantId,
      storagePath: `tmp/${tenantId}/new/b.jpg`,
      contentType: 'image/jpeg',
    });

    expect(await rows(tenantId)).toHaveLength(2);
    await expect(operations.countOutstanding(tenantId, new Date())).resolves.toBe(2);
  });

  it("countOutstanding counts only the tenant's unexpired reservations", async () => {
    const tenantId = uuidv7();
    await uploads.issueWriteUrl({
      tenantId,
      storagePath: `tmp/${tenantId}/u1/photo.jpg`,
      contentType: 'image/jpeg',
    });

    await expect(operations.countOutstanding(tenantId, new Date())).resolves.toBe(1);
    await expect(
      operations.countOutstanding(tenantId, new Date(Date.now() + 60 * 60 * 1000)),
    ).resolves.toBe(0);
    await expect(operations.countOutstanding(uuidv7(), new Date())).resolves.toBe(0);
  });
});
