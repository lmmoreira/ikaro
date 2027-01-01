// @tier standard

import { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BookingErrorCode } from '@ikaro/types';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { ErrorFilter } from '../../../../shared/filters/error.filter';
import { STORAGE_SERVICE } from '../../../../shared/ports/storage.service.port';
import { BookingEntityBuilder } from '../../../../test/builders/booking/index';
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { BookingEntity } from '../entities/booking.entity';

const ROUTE = '/tenants/hotsite/gallery/feature-booking-photo';
const TENANT_A = uuidv7();
const TENANT_B = uuidv7();
const ACTOR_ID = uuidv7();

describe('BookingHotsiteGalleryController (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let storage: InMemoryStorageService;

  beforeAll(async () => {
    ({ app, ds } = await createBookingIntegrationApp({
      extraProviders: [{ provide: APP_FILTER, useClass: ErrorFilter }],
    }));
    storage = app.get(STORAGE_SERVICE);
    // Reading a booking needs its tenant's settings (the currency).
    for (const id of [TENANT_A, TENANT_B]) {
      await ds
        .getRepository(TenantEntity)
        .save(new TenantEntityBuilder().withId(id).withSlug(`gallery-${id}`).build());
    }
  });

  afterAll(async () => {
    await ds.getRepository(BookingEntity).delete({ tenantId: TENANT_A });
    await ds.getRepository(TenantEntity).delete([TENANT_A, TENANT_B]);
    await app.close();
  });

  const photoPath = (tenantId: string, bookingId: string, name: string) =>
    `tenants/${tenantId}/bookings/${bookingId}/${name}.jpg`;

  async function seedBooking(customerId: string | null = null) {
    const id = uuidv7();
    const before = photoPath(TENANT_A, id, 'before');
    const after = photoPath(TENANT_A, id, 'after');
    await ds.getRepository(BookingEntity).save(
      new BookingEntityBuilder()
        .withId(id)
        .withTenantId(TENANT_A)
        .withType(customerId ? 'CUSTOMER' : 'GUEST')
        .withCustomerId(customerId)
        .withStatus('COMPLETED')
        .withBeforeServicePhotoUrls([before])
        .withAfterServicePhotoUrls([after])
        .build(),
    );
    storage.markAsUploaded(before);
    storage.markAsUploaded(after);
    return { id, before, after };
  }

  const feature = (bookingId: string, filePath: string, tenantId = TENANT_A) =>
    request(app.getHttpServer())
      .post(ROUTE)
      .set(actorHeaders(tenantId, ACTOR_ID, 'MANAGER'))
      .send({ bookingId, filePath });

  async function expectRefused(
    send: () => PromiseLike<request.Response>,
    status: number,
    code?: string,
  ): Promise<void> {
    const copies = storage.copiedPaths.length;

    const res = await send();

    expect(res.status).toBe(status);
    if (code) expect(res.body).toMatchObject({ code });
    expect(storage.copiedPaths).toHaveLength(copies);
  }

  it.each([
    { kind: 'guest', customerId: null },
    { kind: 'customer', customerId: uuidv7() },
  ])('publishes the before and after photos of a $kind booking', async ({ customerId }) => {
    const booking = await seedBooking(customerId);

    for (const [sourcePath, photoType] of [
      [booking.before, 'before'],
      [booking.after, 'after'],
    ]) {
      const { body } = await feature(booking.id, sourcePath!).expect(201);

      expect(body.photoType).toBe(photoType);
      expect(body.url).toBe(storage.getPublicUrl(body.filePath));
      expect(storage.copiedPaths).toContainEqual({
        sourcePath,
        destinationPath: body.filePath,
        destinationBucket: 'public',
      });
    }
  });

  it('refuses a photo that is not on the booking', async () => {
    const booking = await seedBooking();
    const other = await seedBooking();

    await expectRefused(
      () => feature(booking.id, other.after),
      400,
      BookingErrorCode.PHOTO_NOT_ON_BOOKING,
    );
  });

  it('refuses a booking that does not exist', async () => {
    const booking = await seedBooking();

    await expectRefused(() => feature(uuidv7(), booking.after), 404, BookingErrorCode.NOT_FOUND);
  });

  it('refuses a missing object and another tenant path', async () => {
    const booking = await seedBooking();
    const foreign = photoPath(TENANT_B, booking.id, 'after');
    storage.markAsUploaded(foreign);

    await expectRefused(
      () => feature(booking.id, photoPath(TENANT_A, booking.id, 'missing')),
      400,
      BookingErrorCode.PHOTO_NOT_UPLOADED,
    );
    await expectRefused(
      () => feature(booking.id, foreign),
      400,
      BookingErrorCode.PHOTO_NOT_UPLOADED,
    );
  });

  it.each(['STAFF', 'CUSTOMER'] as const)('refuses a %s caller', async (role) => {
    const booking = await seedBooking();

    await expectRefused(
      () =>
        request(app.getHttpServer())
          .post(ROUTE)
          .set(actorHeaders(TENANT_A, ACTOR_ID, role))
          .send({ bookingId: booking.id, filePath: booking.after }),
      403,
    );
  });

  it('refuses a caller with no actor', async () => {
    const booking = await seedBooking();

    await expectRefused(
      () =>
        request(app.getHttpServer())
          .post(ROUTE)
          .set('x-tenant-id', TENANT_A)
          .send({ bookingId: booking.id, filePath: booking.after }),
      403,
    );
  });

  it("tenant isolation: tenant B cannot feature through tenant A's booking", async () => {
    const booking = await seedBooking();
    const ownPath = photoPath(TENANT_B, booking.id, 'after');
    storage.markAsUploaded(ownPath);

    await expectRefused(
      () => feature(booking.id, ownPath, TENANT_B),
      404,
      BookingErrorCode.NOT_FOUND,
    );
    await expectRefused(
      () => feature(booking.id, booking.after, TENANT_B),
      400,
      BookingErrorCode.PHOTO_NOT_UPLOADED,
    );
  });
});
