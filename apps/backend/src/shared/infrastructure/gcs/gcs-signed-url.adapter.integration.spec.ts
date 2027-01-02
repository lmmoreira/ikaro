// @tier standard

import { ConfigService } from '@nestjs/config';
import { InvalidStoragePrefixError } from '../../domain/invalid-storage-prefix.error';
import { GcsSignedUrlAdapter } from './gcs-signed-url.adapter';

// Exercises the real adapter against the real fake-gcs-server emulator started in
// integration-global-setup.ts (see docs/API_CONTRACTS.md) — every other
// integration spec in this repo swaps STORAGE_SERVICE for InMemoryStorageService, so nothing
// has ever validated real V4 signed-URL PUT/GET, real cross-bucket copy(), or real delete()
// against an actual GCS-compatible backend until this file.
function makeAdapter(): GcsSignedUrlAdapter {
  const configService = {
    get: (key: string) => process.env[key],
  } as unknown as ConfigService;
  return new GcsSignedUrlAdapter(configService);
}

describe('GcsSignedUrlAdapter (integration — real GCS emulator)', () => {
  let adapter: GcsSignedUrlAdapter;

  beforeAll(() => {
    adapter = makeAdapter();
  });

  it('generateWriteSignedUrl produces a URL that can actually be PUT to', async () => {
    const filePath = `tmp/integration-tenant/${Date.now()}/write-test.txt`;
    const { signedUrl } = await adapter.generateWriteSignedUrl(filePath, 'text/plain');

    const putRes = await fetch(signedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hello from integration test',
    });

    expect(putRes.status).toBe(200);
    await expect(adapter.exists(filePath, 'private')).resolves.toBe(true);
  });

  it('exists() returns false for an object that was never uploaded', async () => {
    const filePath = `tmp/integration-tenant/${Date.now()}/never-uploaded.txt`;
    await expect(adapter.exists(filePath, 'private')).resolves.toBe(false);
  });

  it('copy() with destinationBucket "private" copies within the same (private) bucket', async () => {
    const sourcePath = `tmp/integration-tenant/${Date.now()}/booking-source.jpg`;
    const destPath = `tenants/integration-tenant/bookings/booking-1/${Date.now()}-photo.jpg`;
    const { signedUrl } = await adapter.generateWriteSignedUrl(sourcePath, 'image/jpeg');
    await fetch(signedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: 'fake-jpeg-bytes',
    });

    await adapter.copy(sourcePath, destPath, 'private');

    await expect(adapter.exists(destPath, 'private')).resolves.toBe(true);
    // Confirm it landed in the private bucket, not the public one.
    await expect(adapter.exists(destPath, 'public')).resolves.toBe(false);
  });

  it('copy() defaults to the public bucket (unchanged FeatureBookingPhotoUseCase behavior)', async () => {
    const sourcePath = `tmp/integration-tenant/${Date.now()}/hotsite-source.png`;
    const destPath = `tenants/integration-tenant/hotsite/gallery/${Date.now()}-logo.png`;
    const { signedUrl } = await adapter.generateWriteSignedUrl(sourcePath, 'image/png');
    await fetch(signedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: 'fake-png-bytes',
    });

    await adapter.copy(sourcePath, destPath);

    await expect(adapter.exists(destPath, 'public')).resolves.toBe(true);
    await expect(adapter.exists(destPath, 'private')).resolves.toBe(false);
  });

  it('delete() actually removes the object', async () => {
    const filePath = `tmp/integration-tenant/${Date.now()}/to-delete.txt`;
    const { signedUrl } = await adapter.generateWriteSignedUrl(filePath, 'text/plain');
    await fetch(signedUrl, { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
    await expect(adapter.exists(filePath, 'private')).resolves.toBe(true);

    await adapter.delete(filePath, 'private');

    await expect(adapter.exists(filePath, 'private')).resolves.toBe(false);
  });

  it('delete() is idempotent — deleting an already-removed object does not throw', async () => {
    const filePath = `tmp/integration-tenant/${Date.now()}/already-gone.txt`;
    await expect(adapter.delete(filePath, 'private')).resolves.toBeUndefined();
  });

  it('generateReadSignedUrl produces a URL that can actually be GET to retrieve the uploaded bytes', async () => {
    const filePath = `tenants/integration-tenant/bookings/booking-1/${Date.now()}-read-test.txt`;
    const { signedUrl: writeUrl } = await adapter.generateWriteSignedUrl(filePath, 'text/plain');
    await fetch(writeUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      body: 'read me back',
    });

    const { signedUrl: readUrl } = await adapter.generateReadSignedUrl(filePath, 'private');
    const getRes = await fetch(readUrl);

    expect(getRes.status).toBe(200);
    await expect(getRes.text()).resolves.toBe('read me back');
  });

  it('getPublicUrl returns a stable string template, no round-trip needed', () => {
    const filePath = 'tenants/integration-tenant/hotsite/branding/u1/logo.png';
    expect(adapter.getPublicUrl(filePath)).toBe(
      `${process.env['GCS_PUBLIC_BASE_URL']}/${process.env['GCS_PUBLIC_BUCKET_NAME']}/${filePath}`,
    );
  });

  describe('deletePrefix()', () => {
    async function put(path: string, bucket: 'private' | 'public'): Promise<void> {
      const { signedUrl } = await adapter.generateWriteSignedUrl(path, 'text/plain', bucket);
      const res = await fetch(signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain' },
        body: 'x',
      });
      expect(res.status).toBe(200);
    }

    const uniqueTenant = () => `delete-prefix-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    it('drains a prefix in bounded calls, returns the exact count per call, then 0, and keeps another tenant', async () => {
      const tenant = uniqueTenant();
      const other = uniqueTenant();
      const prefix = `tenants/${tenant}/`;
      for (let index = 0; index < 5; index++)
        await put(`${prefix}bookings/b${index}.txt`, 'private');
      await put(`tenants/${other}/bookings/keep.txt`, 'private');

      const first = await adapter.deletePrefix(prefix, 'private', 2);
      const second = await adapter.deletePrefix(prefix, 'private', 2);
      const third = await adapter.deletePrefix(prefix, 'private', 2);
      const fourth = await adapter.deletePrefix(prefix, 'private', 2);

      expect([first, second, third, fourth]).toEqual([
        { listed: 2, deleted: 2 },
        { listed: 2, deleted: 2 },
        { listed: 1, deleted: 1 },
        { listed: 0, deleted: 0 },
      ]);
      await expect(adapter.exists(`${prefix}bookings/b0.txt`, 'private')).resolves.toBe(false);
      await expect(adapter.exists(`tenants/${other}/bookings/keep.txt`, 'private')).resolves.toBe(
        true,
      );
      await adapter.deletePrefix(`tenants/${other}/`, 'private', 10);
    });

    it('deletes in the named bucket only', async () => {
      const tenant = uniqueTenant();
      const path = `tenants/${tenant}/hotsite/hero.txt`;
      await put(path, 'private');
      await put(path, 'public');

      await expect(adapter.deletePrefix(`tenants/${tenant}/`, 'public', 10)).resolves.toEqual({
        listed: 1,
        deleted: 1,
      });

      await expect(adapter.exists(path, 'public')).resolves.toBe(false);
      await expect(adapter.exists(path, 'private')).resolves.toBe(true);
      await adapter.deletePrefix(`tenants/${tenant}/`, 'private', 10);
    });

    it('returns 0 for a prefix that holds nothing', async () => {
      await expect(
        adapter.deletePrefix(`tenants/${uniqueTenant()}/`, 'private', 10),
      ).resolves.toEqual({
        listed: 0,
        deleted: 0,
      });
    });

    it('refuses a prefix without the trailing slash, so one tenant id can never match another', async () => {
      const tenant = uniqueTenant();
      await put(`tenants/${tenant}0/bookings/other.txt`, 'private');

      await expect(adapter.deletePrefix(`tenants/${tenant}`, 'private', 10)).rejects.toThrow(
        InvalidStoragePrefixError,
      );

      await expect(
        adapter.exists(`tenants/${tenant}0/bookings/other.txt`, 'private'),
      ).resolves.toBe(true);
      await adapter.deletePrefix(`tenants/${tenant}0/`, 'private', 10);
    });
  });
});
