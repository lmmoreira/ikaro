import { BookingBuilder } from '../../../../test/builders/booking/index';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { BookingStatus } from '../../domain/booking.aggregate';
import {
  BookingNotFoundError,
  BookingPhotoNotOnBookingError,
  BookingPhotoNotUploadedError,
} from '../../domain/errors/booking-domain.error';
import { FeatureBookingPhotoUseCase } from './feature-booking-photo.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000001';
const TENANT_B = '10000000-0000-4000-8000-000000000002';
const BOOKING_ID = '20000000-0000-4000-8000-000000000001';
const folder = `tenants/${TENANT_A}/bookings/${BOOKING_ID}`;
const BEFORE_PHOTO = `${folder}/before-1.jpg`;
const AFTER_PHOTO = `${folder}/after-1.jpg`;
const BOTH_PHOTO = `${folder}/both-1.jpg`;
const UNLISTED_PHOTO = `${folder}/unlisted-1.jpg`;
const OTHER_BOOKING_PHOTO = `tenants/${TENANT_A}/bookings/another-booking/after-1.jpg`;

describe('FeatureBookingPhotoUseCase', () => {
  let storageService: InMemoryStorageService;
  let bookingRepository: InMemoryBookingRepository;
  let useCase: FeatureBookingPhotoUseCase;

  const saveBooking = (before: string[], after: string[], status = BookingStatus.COMPLETED) =>
    bookingRepository.save(
      new BookingBuilder()
        .withId(BOOKING_ID)
        .withTenantId(TENANT_A)
        .withStatus(status)
        .withBeforeServicePhotoUrls(before)
        .withAfterServicePhotoUrls(after)
        .build(),
    );

  const execute = (filePath: string, tenantId = TENANT_A, bookingId = BOOKING_ID) =>
    useCase.execute({ tenantId, bookingId, filePath });

  beforeEach(() => {
    storageService = new InMemoryStorageService();
    bookingRepository = new InMemoryBookingRepository();
    for (const path of [BEFORE_PHOTO, AFTER_PHOTO, BOTH_PHOTO, UNLISTED_PHOTO]) {
      storageService.markAsUploaded(path);
    }
    storageService.markAsUploaded(OTHER_BOOKING_PHOTO);
    useCase = new FeatureBookingPhotoUseCase(bookingRepository, storageService);
  });

  it.each([
    { photo: BEFORE_PHOTO, expected: 'before' },
    { photo: AFTER_PHOTO, expected: 'after' },
  ])(
    'labels the photo $expected from the list it is found in and publishes a copy',
    async ({ photo, expected }) => {
      await saveBooking([BEFORE_PHOTO], [AFTER_PHOTO]);

      const result = await execute(photo);

      expect(result.photoType).toBe(expected);
      expect(result.filePath).toMatch(
        new RegExp(`^tenants/${TENANT_A}/hotsite/gallery/[0-9a-f-]+/[a-z]+-1\\.jpg$`),
      );
      expect(result.url).toBe(storageService.getPublicUrl(result.filePath));
      expect(storageService.copiedPaths).toEqual([
        { sourcePath: photo, destinationPath: result.filePath, destinationBucket: 'public' },
      ]);
    },
  );

  it.each([
    {
      label: 'a path not on the booking',
      before: [BEFORE_PHOTO],
      after: [],
      photo: UNLISTED_PHOTO,
    },
    { label: 'a booking with no photos', before: [], after: [], photo: BEFORE_PHOTO },
    {
      label: 'a path in both lists',
      before: [BOTH_PHOTO],
      after: [BOTH_PHOTO],
      photo: BOTH_PHOTO,
    },
    {
      label: "a path under another booking's folder",
      before: [BEFORE_PHOTO],
      after: [AFTER_PHOTO],
      photo: OTHER_BOOKING_PHOTO,
    },
  ])('rejects $label without copying', async ({ before, after, photo }) => {
    await saveBooking(before, after);

    await expect(execute(photo)).rejects.toThrow(BookingPhotoNotOnBookingError);
    expect(storageService.copiedPaths).toEqual([]);
  });

  it('accepts a path listed twice in the same list', async () => {
    await saveBooking([], [AFTER_PHOTO, AFTER_PHOTO]);

    await expect(execute(AFTER_PHOTO)).resolves.toMatchObject({ photoType: 'after' });
  });

  it('accepts a booking that is not completed', async () => {
    await saveBooking([BEFORE_PHOTO], [], BookingStatus.APPROVED);

    await expect(execute(BEFORE_PHOTO)).resolves.toMatchObject({ photoType: 'before' });
  });

  it('rejects an unknown booking without copying', async () => {
    await expect(execute(BEFORE_PHOTO)).rejects.toThrow(BookingNotFoundError);
    expect(storageService.copiedPaths).toEqual([]);
  });

  it('tenant isolation: does not find another tenant booking', async () => {
    await saveBooking([BEFORE_PHOTO], []);
    const ownPath = `tenants/${TENANT_B}/bookings/${BOOKING_ID}/before-1.jpg`;
    storageService.markAsUploaded(ownPath);

    await expect(execute(ownPath, TENANT_B)).rejects.toThrow(BookingNotFoundError);
    expect(storageService.copiedPaths).toEqual([]);
  });

  it.each([
    { label: 'a listed photo whose object is missing', photo: `${folder}/missing.jpg` },
    {
      label: "another tenant's path",
      photo: `tenants/${TENANT_B}/bookings/${BOOKING_ID}/after-1.jpg`,
    },
  ])('rejects $label before reading any booking', async ({ photo }) => {
    await saveBooking([], [`${folder}/missing.jpg`]);
    const findById = jest.spyOn(bookingRepository, 'findById');

    await expect(execute(photo)).rejects.toThrow(BookingPhotoNotUploadedError);
    expect(findById).not.toHaveBeenCalled();
    expect(storageService.copiedPaths).toEqual([]);
  });
});
