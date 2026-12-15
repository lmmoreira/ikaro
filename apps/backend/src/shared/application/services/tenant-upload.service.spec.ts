import { TenantPurgingError } from '../../domain/tenant-admission.errors';
import { InMemoryStorageService } from '../../../test/infrastructure/in-memory-storage.service';
import { makeTenantUploadService } from '../../../test/utils/tenant-upload-service-fixture';

const TENANT = '10000000-0000-4000-8000-0000000000a1';
const OTHER = '10000000-0000-4000-8000-0000000000b2';
const PATH = `tmp/${TENANT}/upload-1/photo.jpg`;

describe('TenantUploadService', () => {
  let storage: InMemoryStorageService;
  let fixture: ReturnType<typeof makeTenantUploadService>;

  beforeEach(() => {
    storage = new InMemoryStorageService();
    fixture = makeTenantUploadService(storage);
  });

  const issue = (tenantId = TENANT, storagePath = PATH) =>
    fixture.service.issueWriteUrl({ tenantId, storagePath, contentType: 'image/jpeg' });

  it('reserves, creates the placeholder, then signs a PUT bound to exactly that generation', async () => {
    const result = await issue();

    const [row] = fixture.operations.all;
    expect(row).toMatchObject({ tenantId: TENANT, storagePath: PATH, status: 'READY' });
    expect(storage.placeholders).toEqual([PATH]);
    expect(storage.writeSignedOptions).toEqual([
      { storagePath: PATH, ifGenerationMatch: row.generation! },
    ]);
    expect(result.requiredHeaders['x-goog-if-generation-match']).toBe(row.generation);
  });

  it('never binds generation zero: a deletion would let the URL create the object again', async () => {
    await issue();

    expect(storage.writeSignedOptions[0].ifGenerationMatch).not.toBe('0');
    expect(storage.writeSignedOptions[0].ifGenerationMatch).toMatch(/^[1-9]\d*$/);
  });

  it('refuses a purging tenant before any storage work: no row, no placeholder, no URL', async () => {
    fixture.admitted.access.seedPurging(TENANT);

    await expect(issue()).rejects.toBeInstanceOf(TenantPurgingError);

    expect(fixture.operations.all).toEqual([]);
    expect(storage.placeholders).toEqual([]);
    expect(storage.uploadedPaths).toEqual([]);
  });

  it('capability_issuance_racing_the_fence: a purge admitted after the reservation removes the placeholder and issues no URL', async () => {
    const original = storage.createPlaceholder.bind(storage);
    jest.spyOn(storage, 'createPlaceholder').mockImplementation(async (path, bucket) => {
      const created = await original(path, bucket);
      // The purge request commits while the placeholder is being created, outside the fence.
      fixture.admitted.access.seedPurgeFlagOnly(TENANT);
      return created;
    });

    await expect(issue()).rejects.toBeInstanceOf(TenantPurgingError);

    expect(storage.deletedPaths).toEqual([PATH]);
    expect(storage.uploadedPaths).toEqual([]);
  });

  it('a placeholder creation failure issues no URL and settles the row once the path is confirmed gone', async () => {
    storage.placeholderError = new Error('storage down');

    await expect(issue()).rejects.toThrow('storage down');

    expect(storage.uploadedPaths).toEqual([]);
    expect(storage.deletedPaths).toEqual([PATH]);
    expect(fixture.operations.all).toEqual([]);
  });

  it('crash_after_placeholder_stays_outstanding: a failed cleanup leaves the row RESERVED and counted whatever its age', async () => {
    storage.placeholderError = new Error('storage down');
    jest.spyOn(storage, 'delete').mockRejectedValue(new Error('still down'));

    await expect(issue()).rejects.toThrow('storage down');

    expect(fixture.operations.all).toEqual([expect.objectContaining({ status: 'RESERVED' })]);
    const aDayLater = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await expect(fixture.operations.countOutstanding(TENANT, aDayLater)).resolves.toBe(1);
  });

  it("cleans only this tenant's expired READY reservations on the next reservation", async () => {
    const expired = new Date(Date.now() - 60 * 60 * 1000);
    for (const tenantId of [TENANT, OTHER]) {
      await fixture.operations.insertReserved({
        tenantId,
        id: `${tenantId}-old`,
        storagePath: `tmp/${tenantId}/old/a.jpg`,
        bucket: 'private',
        expiresAt: expired,
      });
      await fixture.operations.markReady(tenantId, `${tenantId}-old`, '5');
    }
    const service = fixture.service;

    await service.issueWriteUrl({
      tenantId: TENANT,
      storagePath: `tmp/${TENANT}/new/b.jpg`,
      contentType: 'image/jpeg',
    });

    const paths = fixture.operations.all.map((row) => row.storagePath);
    expect(paths).toContain(`tmp/${OTHER}/old/a.jpg`);
    expect(paths).not.toContain(`tmp/${TENANT}/old/a.jpg`);
    expect(paths).toContain(`tmp/${TENANT}/new/b.jpg`);
  });

  it('countOutstanding exposes the live reservations the STORAGE purge step waits for', async () => {
    await issue();

    await expect(fixture.operations.countOutstanding(TENANT, new Date())).resolves.toBe(1);
    await expect(fixture.operations.countOutstanding(OTHER, new Date())).resolves.toBe(0);
  });

  it('an expired RESERVED or PROMOTING row is neither cleaned nor forgotten: only a result settles it', async () => {
    const expired = new Date(Date.now() - 60 * 60 * 1000);
    await fixture.operations.insertReserved({
      tenantId: TENANT,
      id: 'reserved-old',
      storagePath: `tmp/${TENANT}/old/reserved.jpg`,
      bucket: 'private',
      expiresAt: expired,
    });
    await fixture.operations.beginPromotions(
      TENANT,
      [{ storagePath: `tmp/${TENANT}/old/promoting.jpg`, generation: '9' }],
      expired,
    );

    await issue();

    const statuses = fixture.operations.all.map((row) => row.status).sort();
    expect(statuses).toEqual(['PROMOTING', 'READY', 'RESERVED']);
    await expect(fixture.operations.countOutstanding(TENANT, new Date())).resolves.toBe(3);

    await fixture.operations.settle(TENANT, `tmp/${TENANT}/old/promoting.jpg`);
    await expect(fixture.operations.countOutstanding(TENANT, new Date())).resolves.toBe(2);
  });
});
