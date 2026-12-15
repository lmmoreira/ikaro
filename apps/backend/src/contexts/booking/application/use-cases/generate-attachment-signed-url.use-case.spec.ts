import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { makeTenantUploadService } from '../../../../test/utils/tenant-upload-service-fixture';
import { TenantPurgingError } from '../../../../shared/domain/tenant-admission.errors';
import { GenerateAttachmentSignedUrlUseCase } from './generate-attachment-signed-url.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000301';
const TENANT_B = '10000000-0000-4000-8000-000000000302';

describe('GenerateAttachmentSignedUrlUseCase', () => {
  let storageService: InMemoryStorageService;
  let useCase: GenerateAttachmentSignedUrlUseCase;
  let uploads: ReturnType<typeof makeTenantUploadService>;

  beforeEach(() => {
    storageService = new InMemoryStorageService();
    uploads = makeTenantUploadService(storageService);
    useCase = new GenerateAttachmentSignedUrlUseCase(uploads.service);
  });

  it('binds the PUT to the placeholder generation and returns the headers the client must send', async () => {
    const result = await useCase.execute({
      fileName: 'car.jpg',
      contentType: 'image/jpeg',
      tenantId: TENANT_A,
    });

    const generation = uploads.operations.all[0].generation;
    expect(generation).not.toBeNull();
    expect(generation).not.toBe('0');
    expect(result.requiredHeaders).toEqual({
      'Content-Type': 'image/jpeg',
      'x-goog-if-generation-match': generation,
    });
  });

  it('refuses_a_purging_tenant_and_writes_nothing: no reservation, no placeholder, no URL', async () => {
    uploads.admitted.access.seedPurging(TENANT_A);

    await expect(
      useCase.execute({ fileName: 'car.jpg', contentType: 'image/jpeg', tenantId: TENANT_A }),
    ).rejects.toBeInstanceOf(TenantPurgingError);

    expect(uploads.operations.all).toEqual([]);
    expect(storageService.placeholders).toEqual([]);
    expect(storageService.uploadedPaths).toEqual([]);
  });

  it('builds a tmp/ staging filePath regardless of whether a booking exists yet', async () => {
    const result = await useCase.execute({
      fileName: 'car-front.jpg',
      contentType: 'image/jpeg',
      tenantId: TENANT_A,
    });

    expect(result.signedUrl).toContain('http://fake-gcs/bucket/');
    expect(result.filePath).toMatch(new RegExp(`^tmp/${TENANT_A}/[^/]+/car-front\\.jpg$`));
    expect(result.expiresAt).toBeDefined();
  });

  it('generates a unique staging folder each call', async () => {
    const r1 = await useCase.execute({
      fileName: 'a.jpg',
      contentType: 'image/jpeg',
      tenantId: TENANT_A,
    });
    const r2 = await useCase.execute({
      fileName: 'a.jpg',
      contentType: 'image/jpeg',
      tenantId: TENANT_A,
    });
    expect(r1.filePath).not.toBe(r2.filePath);
  });

  it('scopes the generated path to the requesting tenant', async () => {
    const result = await useCase.execute({
      fileName: 'after.jpg',
      contentType: 'image/jpeg',
      tenantId: TENANT_B,
    });

    expect(result.filePath.startsWith(`tmp/${TENANT_B}/`)).toBe(true);
  });
});
