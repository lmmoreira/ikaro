import { ConfigService } from '@nestjs/config';
import { Storage } from '@google-cloud/storage';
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
    mockBucket = jest.fn().mockReturnValue({ exists: mockBucketExists, file: mockFile });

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
        undefined,
      );
      expect(mockCloudRunGetSignedUrl).toHaveBeenNthCalledWith(
        2,
        'ikaro-uploads-staging',
        'path/file.jpg',
        'GET',
        expect.any(Date),
        undefined,
        undefined,
      );
      expect(mockGetSignedUrl).not.toHaveBeenCalled();
    });

    it('signs the generation precondition into the PUT and returns it as a required header', async () => {
      process.env['K_SERVICE'] = 'ikaro-backend';
      mockCloudRunGetSignedUrl.mockResolvedValue('https://storage.googleapis.com/signed');
      const service = makeService({ GCS_BUCKET_NAME: 'ikaro-uploads-staging' });

      const result = await service.generateWriteSignedUrl(
        'path/file.jpg',
        'image/jpeg',
        'private',
        {
          ifGenerationMatch: '1700000000',
        },
      );

      expect(mockCloudRunGetSignedUrl).toHaveBeenCalledWith(
        'ikaro-uploads-staging',
        'path/file.jpg',
        'PUT',
        expect.any(Date),
        'image/jpeg',
        { 'x-goog-if-generation-match': '1700000000' },
      );
      expect(result.requiredHeaders).toEqual({
        'Content-Type': 'image/jpeg',
        'x-goog-if-generation-match': '1700000000',
      });
    });

    it('signs the precondition on the local path too, and omits it when none is asked for', async () => {
      const service = makeService({});

      const bound = await service.generateWriteSignedUrl('p.jpg', 'image/jpeg', 'private', {
        ifGenerationMatch: '7',
      });
      expect(mockGetSignedUrl).toHaveBeenLastCalledWith(
        expect.objectContaining({ extensionHeaders: { 'x-goog-if-generation-match': '7' } }),
      );
      expect(bound.requiredHeaders['x-goog-if-generation-match']).toBe('7');

      const plain = await service.generateWriteSignedUrl('p.jpg', 'image/jpeg');
      expect(plain.requiredHeaders).toEqual({ 'Content-Type': 'image/jpeg' });
    });
  });

  describe('createPlaceholder() and getObjectState()', () => {
    it('creates an empty object only if absent and returns its generation', async () => {
      const mockSave = jest.fn().mockResolvedValue(undefined);
      const mockGetMetadata = jest.fn().mockResolvedValue([{ generation: 1700000001, size: '0' }]);
      mockFile.mockReturnValue({ save: mockSave, getMetadata: mockGetMetadata });
      const service = makeService({});

      await expect(service.createPlaceholder('tmp/t/u/a.jpg')).resolves.toEqual({
        generation: '1700000001',
      });
      expect(mockSave).toHaveBeenCalledWith('', {
        resumable: false,
        preconditionOpts: { ifGenerationMatch: 0 },
      });
    });

    it('reports the current generation and size, or null when the object is gone', async () => {
      const mockGetMetadata = jest.fn().mockResolvedValue([{ generation: 42, size: '1024' }]);
      mockFile.mockReturnValue({ getMetadata: mockGetMetadata });
      const service = makeService({});

      await expect(service.getObjectState('tmp/t/u/a.jpg')).resolves.toEqual({
        generation: '42',
        size: 1024,
      });
      mockGetMetadata.mockRejectedValue({ code: 404 });
      await expect(service.getObjectState('tmp/t/u/a.jpg')).resolves.toBeNull();
    });

    it('propagates a metadata failure that is not a 404 so the caller fails closed', async () => {
      const failure = Object.assign(new Error('unavailable'), { code: 503 });
      mockFile.mockReturnValue({ getMetadata: jest.fn().mockRejectedValue(failure) });
      const service = makeService({});

      await expect(service.getObjectState('tmp/t/u/a.jpg')).rejects.toBe(failure);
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

    it('pins the source generation so a deleted or replaced object fails the copy', async () => {
      const service = makeService({});
      await service.copy('tmp/t1/uuid/car.jpg', 'tenants/t1/bookings/b1/car.jpg', 'private', {
        sourceGeneration: '1700000000',
      });
      expect(mockFile).toHaveBeenNthCalledWith(1, 'tmp/t1/uuid/car.jpg', {
        generation: 1700000000,
      });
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
});
