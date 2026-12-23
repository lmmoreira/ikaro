import { ConfigService } from '@nestjs/config';
import { Storage } from '@google-cloud/storage';
import { InvalidStoragePrefixError } from '../../domain/invalid-storage-prefix.error';
import { GcsSignedUrlAdapter } from './gcs-signed-url.adapter';

jest.mock('@google-cloud/storage');
const mockCloudRunGetSignedUrl = jest.fn();
jest.mock('./cloud-run-gcs-v4-signer', () => ({
  CloudRunGcsV4Signer: jest.fn().mockImplementation(() => ({
    getSignedUrl: mockCloudRunGetSignedUrl,
  })),
}));

const MockStorage = Storage as jest.MockedClass<typeof Storage>;

describe('GcsSignedUrlAdapter', () => {
  const originalKService = process.env['K_SERVICE'];
  let mockGetSignedUrl: jest.Mock;
  let mockFileExists: jest.Mock;
  let mockBucketExists: jest.Mock;
  let mockCreateBucket: jest.Mock;
  let mockFile: jest.Mock;
  let mockBucket: jest.Mock;
  let mockDelete: jest.Mock;
  let mockCopy: jest.Mock;
  let mockGetFiles: jest.Mock;

  function makeConfig(overrides: Record<string, string | undefined> = {}): ConfigService {
    return {
      get: jest.fn((key: string) => overrides[key]),
    } as unknown as ConfigService;
  }

  function makeService(configValues: Record<string, string | undefined> = {}): GcsSignedUrlAdapter {
    return new GcsSignedUrlAdapter(makeConfig(configValues));
  }

  beforeEach(() => {
    delete process.env['K_SERVICE'];
    mockCloudRunGetSignedUrl.mockReset();
    mockGetSignedUrl = jest
      .fn()
      .mockResolvedValue(['https://storage.googleapis.com/bucket/path?X-Goog-Signature=abc']);
    mockFileExists = jest.fn().mockResolvedValue([true]);
    mockDelete = jest.fn().mockResolvedValue(undefined);
    mockCopy = jest.fn().mockResolvedValue(undefined);
    mockFile = jest.fn().mockReturnValue({
      getSignedUrl: mockGetSignedUrl,
      exists: mockFileExists,
      delete: mockDelete,
      copy: mockCopy,
    });
    mockBucketExists = jest.fn().mockResolvedValue([true]);
    mockCreateBucket = jest.fn().mockResolvedValue(undefined);
    mockGetFiles = jest.fn().mockResolvedValue([[]]);
    mockBucket = jest.fn().mockReturnValue({
      exists: mockBucketExists,
      file: mockFile,
      getFiles: mockGetFiles,
    });

    MockStorage.mockImplementation(
      () =>
        ({
          bucket: mockBucket,
          createBucket: mockCreateBucket,
        }) as unknown as Storage,
    );
  });

  afterEach(() => {
    if (originalKService === undefined) delete process.env['K_SERVICE'];
    else process.env['K_SERVICE'] = originalKService;
    jest.clearAllMocks();
  });

  describe('constructor', () => {
    it('configures the direct Cloud Run auth client for Storage API operations', () => {
      process.env['K_SERVICE'] = 'ikaro-backend';
      makeService({ GCP_PROJECT: 'ikaro-staging' });

      expect(MockStorage).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'ikaro-staging',
          authClient: expect.any(Object),
        }),
      );
    });

    it('configures emulator endpoint and projectId when GCS_EMULATOR_HOST is set', () => {
      makeService({ GCS_EMULATOR_HOST: 'http://localhost:4443' });
      expect(MockStorage).toHaveBeenCalledWith(
        expect.objectContaining({
          apiEndpoint: 'http://localhost:4443',
          projectId: 'ikaro-local',
        }),
      );
    });

    it('sets keyFilename when GCS_KEY_FILE is set', () => {
      makeService({ GCS_KEY_FILE: '/path/to/key.json' });
      expect(MockStorage).toHaveBeenCalledWith(
        expect.objectContaining({ keyFilename: '/path/to/key.json' }),
      );
    });

    it('uses default Storage configuration when neither emulator nor key file is configured', () => {
      makeService({});
      expect(MockStorage).toHaveBeenCalledWith({});
    });
  });

  describe('onApplicationBootstrap()', () => {
    it('returns early without accessing GCS when no emulator host is configured', async () => {
      const service = makeService({});
      await service.onApplicationBootstrap();
      expect(mockBucket).not.toHaveBeenCalled();
    });

    it('creates bucket when emulator is set and bucket does not exist', async () => {
      mockBucketExists.mockResolvedValue([false]);
      const service = makeService({ GCS_EMULATOR_HOST: 'http://localhost:4443' });
      await service.onApplicationBootstrap();
      expect(mockCreateBucket).toHaveBeenCalledWith('ikaro-local');
    });

    it('does not create bucket when emulator is set and bucket already exists', async () => {
      mockBucketExists.mockResolvedValue([true]);
      const service = makeService({ GCS_EMULATOR_HOST: 'http://localhost:4443' });
      await service.onApplicationBootstrap();
      expect(mockCreateBucket).not.toHaveBeenCalled();
    });
  });

  describe('generateWriteSignedUrl()', () => {
    it('returns the signedUrl and an expiresAt Date', async () => {
      const service = makeService({});
      const result = await service.generateWriteSignedUrl(
        'tenants/t1/uploads/uuid/car.jpg',
        'image/jpeg',
      );
      expect(result.signedUrl).toBe(
        'https://storage.googleapis.com/bucket/path?X-Goog-Signature=abc',
      );
      expect(result.expiresAt).toBeInstanceOf(Date);
    });

    it('calls getSignedUrl with v4, write action and correct contentType', async () => {
      const service = makeService({});
      await service.generateWriteSignedUrl('tenants/t1/uploads/uuid/car.jpg', 'image/png');
      expect(mockGetSignedUrl).toHaveBeenCalledWith(
        expect.objectContaining({ version: 'v4', action: 'write', contentType: 'image/png' }),
      );
    });

    it('passes the correct file path to the storage bucket', async () => {
      const service = makeService({});
      const path = 'tenants/abc/bookings/def/photo.jpg';
      await service.generateWriteSignedUrl(path, 'image/jpeg');
      expect(mockFile).toHaveBeenCalledWith(path);
    });

    it('uses custom bucket name from config', async () => {
      const service = makeService({ GCS_BUCKET_NAME: 'my-prod-bucket' });
      await service.generateWriteSignedUrl('path/file.jpg', 'image/jpeg');
      expect(mockBucket).toHaveBeenCalledWith('my-prod-bucket');
    });

    it('defaults to ikaro-local bucket when GCS_BUCKET_NAME is not set', async () => {
      const service = makeService({});
      await service.generateWriteSignedUrl('path/file.jpg', 'image/jpeg');
      expect(mockBucket).toHaveBeenCalledWith('ikaro-local');
    });

    it('sets expiresAt approximately 15 minutes in the future', async () => {
      const before = Date.now();
      const service = makeService({});
      const result = await service.generateWriteSignedUrl('path/file.jpg', 'image/jpeg');
      const after = Date.now();
      const expiresMs = result.expiresAt.getTime();
      const ttlMs = 15 * 60 * 1000;
      expect(expiresMs).toBeGreaterThanOrEqual(before + ttlMs - 100);
      expect(expiresMs).toBeLessThanOrEqual(after + ttlMs + 100);
    });
  });

  describe('generateReadSignedUrl()', () => {
    it('returns the signedUrl and an expiresAt Date', async () => {
      const service = makeService({});
      const result = await service.generateReadSignedUrl('tenants/t1/bookings/b1/car.jpg');
      expect(result.signedUrl).toBe(
        'https://storage.googleapis.com/bucket/path?X-Goog-Signature=abc',
      );
      expect(result.expiresAt).toBeInstanceOf(Date);
    });

    it('calls getSignedUrl with v4, read action and no contentType', async () => {
      const service = makeService({});
      await service.generateReadSignedUrl('tenants/t1/bookings/b1/car.jpg');
      expect(mockGetSignedUrl).toHaveBeenCalledWith({
        version: 'v4',
        action: 'read',
        expires: expect.any(Date),
      });
    });

    it('passes the correct file path to the storage bucket', async () => {
      const service = makeService({});
      const path = 'tenants/abc/bookings/def/photo.jpg';
      await service.generateReadSignedUrl(path);
      expect(mockFile).toHaveBeenCalledWith(path);
    });

    it('uses the public bucket when bucket is "public"', async () => {
      const service = makeService({});
      await service.generateReadSignedUrl('hotsite/banner.jpg', 'public');
      expect(mockBucket).toHaveBeenCalledWith('ikaro-local-public');
    });
  });

  describe('Cloud Run signing', () => {
    it('uses the Cloud Run signer for write and read URLs', async () => {
      process.env['K_SERVICE'] = 'ikaro-backend';
      mockCloudRunGetSignedUrl.mockResolvedValue('https://storage.googleapis.com/signed');
      const service = makeService({ GCS_BUCKET_NAME: 'ikaro-uploads-staging' });

      const writeResult = await service.generateWriteSignedUrl('path/file.jpg', 'image/jpeg');
      const readResult = await service.generateReadSignedUrl('path/file.jpg');

      expect(writeResult.signedUrl).toBe('https://storage.googleapis.com/signed');
      expect(readResult.signedUrl).toBe('https://storage.googleapis.com/signed');
      expect(mockCloudRunGetSignedUrl).toHaveBeenNthCalledWith(
        1,
        'ikaro-uploads-staging',
        'path/file.jpg',
        'PUT',
        expect.any(Date),
        'image/jpeg',
      );
      expect(mockCloudRunGetSignedUrl).toHaveBeenNthCalledWith(
        2,
        'ikaro-uploads-staging',
        'path/file.jpg',
        'GET',
        expect.any(Date),
        undefined,
      );
      expect(mockGetSignedUrl).not.toHaveBeenCalled();
    });
  });

  describe('exists()', () => {
    it('returns true when the file exists in the bucket', async () => {
      mockFileExists.mockResolvedValue([true]);
      const service = makeService({});
      await expect(service.exists('tenants/t1/uploads/uuid/car.jpg')).resolves.toBe(true);
    });

    it('returns false when the file does not exist in the bucket', async () => {
      mockFileExists.mockResolvedValue([false]);
      const service = makeService({});
      await expect(service.exists('tenants/t1/uploads/uuid/missing.jpg')).resolves.toBe(false);
    });

    it('passes the correct file path to the storage bucket', async () => {
      const service = makeService({});
      const path = 'tenants/abc/bookings/def/photo.jpg';
      await service.exists(path);
      expect(mockFile).toHaveBeenCalledWith(path);
    });

    it('uses custom bucket name from config', async () => {
      const service = makeService({ GCS_BUCKET_NAME: 'my-prod-bucket' });
      await service.exists('path/file.jpg');
      expect(mockBucket).toHaveBeenCalledWith('my-prod-bucket');
    });
  });

  describe('copy()', () => {
    it('copies private→public by default (unchanged existing behavior)', async () => {
      const service = makeService({});
      await service.copy('tmp/t1/uuid/logo.png', 'tenants/t1/hotsite/branding/uuid/logo.png');
      expect(mockBucket).toHaveBeenNthCalledWith(1, 'ikaro-local');
      expect(mockFile).toHaveBeenNthCalledWith(1, 'tmp/t1/uuid/logo.png');
      expect(mockBucket).toHaveBeenNthCalledWith(2, 'ikaro-local-public');
      expect(mockFile).toHaveBeenNthCalledWith(2, 'tenants/t1/hotsite/branding/uuid/logo.png');
      expect(mockCopy).toHaveBeenCalled();
    });

    it('copies private→private when destinationBucket is "private"', async () => {
      const service = makeService({});
      await service.copy('tmp/t1/uuid/car.jpg', 'tenants/t1/bookings/b1/car.jpg', 'private');
      expect(mockBucket).toHaveBeenNthCalledWith(1, 'ikaro-local');
      expect(mockFile).toHaveBeenNthCalledWith(1, 'tmp/t1/uuid/car.jpg');
      expect(mockBucket).toHaveBeenNthCalledWith(2, 'ikaro-local');
      expect(mockFile).toHaveBeenNthCalledWith(2, 'tenants/t1/bookings/b1/car.jpg');
      expect(mockCopy).toHaveBeenCalled();
    });

    it('always reads the source from the private bucket, even when destination is public', async () => {
      const service = makeService({});
      await service.copy(
        'tmp/t1/uuid/logo.png',
        'tenants/t1/hotsite/branding/uuid/logo.png',
        'public',
      );
      expect(mockBucket).toHaveBeenNthCalledWith(1, 'ikaro-local');
    });
  });

  describe('delete()', () => {
    it('deletes the file from the default (private) bucket', async () => {
      const service = makeService({});
      await service.delete('tenants/t1/uploads/uuid/car.jpg');
      expect(mockBucket).toHaveBeenCalledWith('ikaro-local');
      expect(mockFile).toHaveBeenCalledWith('tenants/t1/uploads/uuid/car.jpg');
      expect(mockDelete).toHaveBeenCalled();
    });

    it('deletes the file from the public bucket when bucket is "public"', async () => {
      const service = makeService({});
      await service.delete('tenants/t1/hotsite/branding/logo.png', 'public');
      expect(mockBucket).toHaveBeenCalledWith('ikaro-local-public');
      expect(mockDelete).toHaveBeenCalled();
    });

    it('is idempotent — passes ignoreNotFound so deleting an already-removed file does not throw', async () => {
      const service = makeService({});
      await service.delete('tenants/t1/uploads/uuid/car.jpg');
      expect(mockDelete).toHaveBeenCalledWith({ ignoreNotFound: true });
    });
  });

  describe('deletePrefix()', () => {
    const listed = (count: number) => Array.from({ length: count }, () => ({ delete: mockDelete }));

    it('lists one page under the prefix with the cap, deletes each file and returns the count', async () => {
      mockGetFiles.mockResolvedValue([listed(3)]);
      const service = makeService({});

      const result = await service.deletePrefix('tenants/t1/', 'private', 1000);

      expect(result).toEqual({ listed: 3, deleted: 3 });
      expect(mockBucket).toHaveBeenCalledWith('ikaro-local');
      expect(mockGetFiles).toHaveBeenCalledWith({
        prefix: 'tenants/t1/',
        maxResults: 1000,
        autoPaginate: false,
      });
      expect(mockDelete).toHaveBeenCalledTimes(3);
    });

    it('uses the public bucket when asked and returns 0 for a missing prefix', async () => {
      const service = makeService({});

      await expect(service.deletePrefix('tenants/t1/', 'public', 10)).resolves.toEqual({
        listed: 0,
        deleted: 0,
      });

      expect(mockBucket).toHaveBeenCalledWith('ikaro-local-public');
      expect(mockDelete).not.toHaveBeenCalled();
    });

    it('lists an object that vanished before its delete but does not count it as removed', async () => {
      mockGetFiles.mockResolvedValue([listed(3)]);
      mockDelete
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(Object.assign(new Error('No such object'), { code: 404 }))
        .mockResolvedValueOnce(undefined);
      const service = makeService({});

      await expect(service.deletePrefix('tmp/t1/', 'private', 1000)).resolves.toEqual({
        listed: 3,
        deleted: 2,
      });
    });

    it('rethrows a delete error that is not a missing object', async () => {
      mockGetFiles.mockResolvedValue([listed(2)]);
      mockDelete.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { code: 403 }));
      const service = makeService({});

      await expect(service.deletePrefix('tmp/t1/', 'private', 1000)).rejects.toThrow('forbidden');
    });

    it('deletes a page larger than its concurrency in slices of 50', async () => {
      const releases: Array<() => void> = [];
      mockDelete.mockImplementation(
        () => new Promise<void>((resolve) => releases.push(() => resolve())),
      );
      mockGetFiles.mockResolvedValue([listed(120)]);
      const service = makeService({});

      const deleted = service.deletePrefix('tmp/t1/', 'private', 1000);
      await new Promise((resolve) => setImmediate(resolve));

      expect(mockDelete).toHaveBeenCalledTimes(50);

      releases.splice(0).forEach((release) => release());
      await new Promise((resolve) => setImmediate(resolve));
      expect(mockDelete).toHaveBeenCalledTimes(100);

      releases.splice(0).forEach((release) => release());
      await new Promise((resolve) => setImmediate(resolve));
      expect(mockDelete).toHaveBeenCalledTimes(120);

      releases.splice(0).forEach((release) => release());
      await expect(deleted).resolves.toEqual({ listed: 120, deleted: 120 });
    });

    it.each(['', 'tenants/t1', 'tenants/', '/'])(
      'refuses the prefix %j before any call',
      async (prefix) => {
        const service = makeService({});

        await expect(service.deletePrefix(prefix, 'private', 10)).rejects.toThrow(
          InvalidStoragePrefixError,
        );

        expect(mockGetFiles).not.toHaveBeenCalled();
      },
    );

    it.each([0, -1, 1.5, Number.NaN])('refuses maxObjects %p', async (maxObjects) => {
      const service = makeService({});

      await expect(service.deletePrefix('tenants/t1/', 'private', maxObjects)).rejects.toThrow(
        RangeError,
      );

      expect(mockGetFiles).not.toHaveBeenCalled();
    });
  });
});
