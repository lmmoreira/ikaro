import { HttpException, HttpStatus } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { REQUIRES_FEATURE_KEY, SUSPENSION_ACCESS_KEY } from '@ikaro/nestjs-http';
import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import { BookingBuilder } from '../../../../test/builders/booking/index';
import { RequestContextBuilder } from '../../../../test/factories/request-context.factory';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { FeatureBookingPhotoSchema } from '../../application/dtos/feature-booking-photo.dto';
import { FeatureBookingPhotoUseCase } from '../../application/use-cases/feature-booking-photo.use-case';
import { BookingHotsiteGalleryController } from './booking-hotsite-gallery.controller';

const TENANT_A = '10000000-0000-4000-8000-000000000001';
const BOOKING_ID = '20000000-0000-4000-8000-000000000001';
const PHOTO = `tenants/${TENANT_A}/bookings/${BOOKING_ID}/after-1.jpg`;

describe('BookingHotsiteGalleryController', () => {
  let controller: BookingHotsiteGalleryController;
  let bookingRepository: InMemoryBookingRepository;
  let storageService: InMemoryStorageService;

  beforeEach(() => {
    bookingRepository = new InMemoryBookingRepository();
    storageService = new InMemoryStorageService();
    storageService.markAsUploaded(PHOTO);
    controller = new BookingHotsiteGalleryController(
      new RequestContextBuilder().withTenantId(TENANT_A).build(),
      new FeatureBookingPhotoUseCase(bookingRepository, storageService),
    );
  });

  it('declares the HOTSITE feature, the default suspension denial and the manager guard', () => {
    const reflector = new Reflector();

    expect(reflector.get(REQUIRES_FEATURE_KEY, BookingHotsiteGalleryController)).toBe('HOTSITE');
    expect(reflector.get(SUSPENSION_ACCESS_KEY, BookingHotsiteGalleryController)).toBe(
      'DEFAULT_DENY',
    );
    expect(Reflect.getMetadata(GUARDS_METADATA, BookingHotsiteGalleryController)).toEqual([
      ManagerRoleGuard,
    ]);
  });

  it('features a photo for the caller tenant', async () => {
    await bookingRepository.save(
      new BookingBuilder()
        .withId(BOOKING_ID)
        .withTenantId(TENANT_A)
        .withAfterServicePhotoUrls([PHOTO])
        .build(),
    );

    const result = await controller.featureBookingPhoto({
      bookingId: BOOKING_ID,
      filePath: PHOTO,
    });

    expect(result.photoType).toBe('after');
  });

  it('maps a domain error to its HTTP status', async () => {
    const err = await controller
      .featureBookingPhoto({ bookingId: BOOKING_ID, filePath: PHOTO })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
  });

  it('has a schema with no photoType field and no path/bookingId rule', () => {
    expect(Object.keys(FeatureBookingPhotoSchema.shape)).toEqual(['bookingId', 'filePath']);
    expect(
      FeatureBookingPhotoSchema.safeParse({
        bookingId: BOOKING_ID,
        filePath: `tenants/${TENANT_A}/bookings/another-booking/after-1.jpg`,
      }).success,
    ).toBe(true);
  });
});
