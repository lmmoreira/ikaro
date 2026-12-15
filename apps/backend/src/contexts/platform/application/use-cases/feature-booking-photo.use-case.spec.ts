import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { HotsiteImageNotUploadedError } from '../../domain/errors/platform-domain.error';
import { TenantPurgingError } from '../../../../shared/domain/tenant-admission.errors';
import { FeatureBookingPhotoUseCase } from './feature-booking-photo.use-case';
import { InMemoryTenantStorageOperationRepository } from '../../../../test/repositories/shared/in-memory-tenant-storage-operation.repository';
import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';

const TENANT_A = '10000000-0000-4000-8000-000000000001';
const TENANT_B = '10000000-0000-4000-8000-000000000002';
const BOOKING_ID = '20000000-0000-4000-8000-000000000001';
const BEFORE_PHOTO = `tenants/${TENANT_A}/bookings/${BOOKING_ID}/before-1.jpg`;
const AFTER_PHOTO = `tenants/${TENANT_A}/bookings/${BOOKING_ID}/after-1.jpg`;
const OTHER_TENANT_PHOTO = `tenants/${TENANT_B}/bookings/${BOOKING_ID}/after-1.jpg`;

describe('FeatureBookingPhotoUseCase', () => {
  let storageService: InMemoryStorageService;
  let useCase: FeatureBookingPhotoUseCase;
  let admitted: InMemoryTenantAdmittedTransaction;
  let operations: InMemoryTenantStorageOperationRepository;

  beforeEach(() => {
    storageService = new InMemoryStorageService();
    storageService.markAsUploaded(BEFORE_PHOTO);
    storageService.markAsUploaded(AFTER_PHOTO);
    storageService.markAsUploaded(OTHER_TENANT_PHOTO);
    admitted = new InMemoryTenantAdmittedTransaction();
    operations = new InMemoryTenantStorageOperationRepository();
    useCase = new FeatureBookingPhotoUseCase(storageService, admitted, operations);
  });

  it('copies the photo into the public bucket and echoes the provided photoType', async () => {
    const result = await useCase.execute({
      tenantId: TENANT_A,
      bookingId: BOOKING_ID,
      filePath: BEFORE_PHOTO,
      photoType: 'before',
    });

    expect(result.photoType).toBe('before');
    expect(result.filePath).toMatch(
      new RegExp(`^tenants/${TENANT_A}/hotsite/gallery/[0-9a-f-]+/before-1\\.jpg$`),
    );
    expect(result.url).toBe(storageService.getPublicUrl(result.filePath));
    expect(storageService.copiedPaths).toContainEqual({
      sourcePath: BEFORE_PHOTO,
      destinationPath: result.filePath,
      destinationBucket: 'public',
    });
  });

  it('echoes photoType "after" when the caller marks the source photo as after', async () => {
    const result = await useCase.execute({
      tenantId: TENANT_A,
      bookingId: BOOKING_ID,
      filePath: AFTER_PHOTO,
      photoType: 'after',
    });

    expect(result.photoType).toBe('after');
  });

  it('throws HotsiteImageNotUploadedError when the source photo does not exist', async () => {
    await expect(
      useCase.execute({
        tenantId: TENANT_A,
        bookingId: BOOKING_ID,
        filePath: `tenants/${TENANT_A}/bookings/${BOOKING_ID}/missing.jpg`,
        photoType: 'after',
      }),
    ).rejects.toThrow(HotsiteImageNotUploadedError);
  });

  it('tenant isolation: cannot feature a photo from another tenant booking', async () => {
    await expect(
      useCase.execute({
        tenantId: TENANT_A,
        bookingId: BOOKING_ID,
        filePath: OTHER_TENANT_PHOTO,
        photoType: 'after',
      }),
    ).rejects.toThrow(HotsiteImageNotUploadedError);
  });

  const feature = () =>
    useCase.execute({
      tenantId: TENANT_A,
      bookingId: BOOKING_ID,
      filePath: BEFORE_PHOTO,
      photoType: 'before',
    });

  it('refuses_a_purging_tenant_and_writes_nothing: no copy, no record', async () => {
    admitted.access.seedPurging(TENANT_A);

    await expect(feature()).rejects.toBeInstanceOf(TenantPurgingError);

    expect(storageService.copiedPaths).toEqual([]);
    expect(operations.all).toEqual([]);
  });

  it('records the copy under the fence before it starts and settles it once it has returned', async () => {
    let recordedDuringCopy: string[] = [];
    jest.spyOn(storageService, 'copy').mockImplementation(async () => {
      recordedDuringCopy = operations.all.map((row) => `${row.status}:${row.storagePath}`);
    });

    await feature();

    expect(recordedDuringCopy).toEqual([`PROMOTING:${BEFORE_PHOTO}`]);
    expect(operations.all).toEqual([]);
  });

  it('a copy that fails still has a result: the record is settled and the error surfaces', async () => {
    jest.spyOn(storageService, 'copy').mockRejectedValue(new Error('boom'));

    await expect(feature()).rejects.toThrow('boom');

    expect(operations.all).toEqual([]);
  });
});
