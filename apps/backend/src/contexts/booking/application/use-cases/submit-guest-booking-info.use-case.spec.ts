import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryBookingStatusTransitionRepository } from '../../../../test/repositories/booking/in-memory-booking-status-transition.repository';
import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { seedOccupancy } from '../../../../test/utils/occupancy-seed';
import { BookingBuilder } from '../../../../test/builders/booking/booking.builder';
import { BookingStatus } from '../../domain/booking.aggregate';
import {
  BookingForbiddenError,
  BookingNotFoundError,
  BookingPhotoNotUploadedError,
} from '../../domain/errors/booking-domain.error';
import { PhotoExistenceService } from '../services/photo-existence.service';
import { SubmitGuestBookingInfoUseCase } from './submit-guest-booking-info.use-case';
import { InMemoryTenantStorageOperationRepository } from '../../../../test/repositories/shared/in-memory-tenant-storage-operation.repository';

const TENANT_A = '10000000-0000-4000-8000-000000000021';
const TENANT_B = '10000000-0000-4000-8000-000000000022';
const CORRELATION_ID = 'corr-guest-info-test';

describe('SubmitGuestBookingInfoUseCase', () => {
  let repo: InMemoryBookingRepository;
  let transitionRepo: InMemoryBookingStatusTransitionRepository;
  let txManager: InMemoryTenantAdmittedTransaction;
  let eventBus: InMemoryEventBus;
  let storageService: InMemoryStorageService;
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let useCase: SubmitGuestBookingInfoUseCase;
  let guestBookingId: string;

  beforeEach(async () => {
    txManager = new InMemoryTenantAdmittedTransaction();
    eventBus = new InMemoryEventBus();
    transitionRepo = new InMemoryBookingStatusTransitionRepository();
    repo = new InMemoryBookingRepository(eventBus, transitionRepo);
    storageService = new InMemoryStorageService();
    occupancyRepo = new InMemoryResourceOccupancyRepository();

    const guestBooking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withCustomerId(null)
      .withStatus(BookingStatus.INFO_REQUESTED)
      .withLinesModified(false)
      .build();
    guestBookingId = guestBooking.id;
    await repo.save(guestBooking);

    useCase = new SubmitGuestBookingInfoUseCase(
      repo,
      txManager,
      new PhotoExistenceService(storageService, new InMemoryTenantStorageOperationRepository()),
      new InMemoryServiceRepository(),
      occupancyRepo,
    );
  });

  it('transitions INFO_REQUESTED → PENDING for a guest booking', async () => {
    const result = await useCase.execute({
      bookingId: guestBookingId,
      contactEmail: 'joao@example.com',
      response: 'Segue a foto do carro',
      tenantId: TENANT_A,
      correlationId: CORRELATION_ID,
    });

    expect(result.status).toBe('PENDING');
    expect(result.bookingId).toBe(guestBookingId);
    expect(result.infoSubmittedAt).toBeDefined();
  });

  it('restarts a hold that already passed, so the answered booking is not expired by the job (TD51)', async () => {
    const booking = await repo.findById(guestBookingId, TENANT_A);
    await seedOccupancy(occupancyRepo, {
      tenantId: TENANT_A,
      bookingLineId: booking!.lines[0].lineId,
      lockState: 'HOLD',
      holdExpiresAt: new Date(Date.now() - 3_600_000),
    });

    await useCase.execute({
      bookingId: guestBookingId,
      contactEmail: 'joao@example.com',
      response: 'Segue a foto do carro',
      tenantId: TENANT_A,
      correlationId: CORRELATION_ID,
    });

    const [row] = await occupancyRepo.findOccupancyByBookingLines(
      TENANT_A,
      booking!.lines.map((line) => line.lineId),
    );
    expect(row.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 25 * 60_000);
  });

  it('records the reply as one audit row for a guest, with no actor id', async () => {
    await useCase.execute({
      bookingId: guestBookingId,
      contactEmail: 'joao@example.com',
      response: 'Segue a foto do carro',
      tenantId: TENANT_A,
      correlationId: CORRELATION_ID,
    });

    expect(transitionRepo.all()).toMatchObject([
      {
        bookingId: guestBookingId,
        fromStatus: 'INFO_REQUESTED',
        toStatus: 'PENDING',
        actorType: 'GUEST',
        actorId: null,
        reason: null,
      },
    ]);
  });

  it('publishes BookingInfoSubmitted event with null customerId', async () => {
    await useCase.execute({
      bookingId: guestBookingId,
      contactEmail: 'joao@example.com',
      response: 'Aqui está a foto',
      tenantId: TENANT_A,
      correlationId: CORRELATION_ID,
    });

    const published = eventBus.published;
    expect(published).toHaveLength(1);
    expect(published[0].eventName).toBe('BookingInfoSubmitted');
    const data = published[0].data as Record<string, unknown>;
    expect(data['customerId']).toBeNull();
    expect(data['submittedByEmail']).toBe('joao@example.com');
  });

  it('throws BookingNotFoundError when booking does not exist', async () => {
    await expect(
      useCase.execute({
        bookingId: '00000000-0000-4000-8000-999999999999',
        contactEmail: 'x@example.com',
        response: 'ok',
        tenantId: TENANT_A,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toBeInstanceOf(BookingNotFoundError);
  });

  it('throws BookingForbiddenError when booking belongs to an authenticated customer', async () => {
    const customerBooking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withCustomerId('customerid-0000-4000-8000-000000000001')
      .withStatus(BookingStatus.INFO_REQUESTED)
      .withLinesModified(false)
      .build();
    await repo.save(customerBooking);

    await expect(
      useCase.execute({
        bookingId: customerBooking.id,
        contactEmail: 'x@example.com',
        response: 'ok',
        tenantId: TENANT_A,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toBeInstanceOf(BookingForbiddenError);
  });

  it('tenant isolation: returns BookingNotFoundError for booking in another tenant', async () => {
    await expect(
      useCase.execute({
        bookingId: guestBookingId,
        contactEmail: 'x@example.com',
        response: 'ok',
        tenantId: TENANT_B,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toBeInstanceOf(BookingNotFoundError);
  });

  it('throws BookingPhotoNotUploadedError when a photo path does not exist in storage', async () => {
    await expect(
      useCase.execute({
        bookingId: guestBookingId,
        contactEmail: 'joao@example.com',
        response: 'Segue a foto do carro',
        photoUrls: [`tmp/${TENANT_A}/upload-1/missing.jpg`],
        tenantId: TENANT_A,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toBeInstanceOf(BookingPhotoNotUploadedError);
  });

  it('promotes photoUrls from tmp/ to the permanent booking path', async () => {
    const tmpPath = `tmp/${TENANT_A}/upload-1/photo1.jpg`;
    storageService.markAsUploaded(tmpPath);

    await useCase.execute({
      bookingId: guestBookingId,
      contactEmail: 'joao@example.com',
      response: 'Segue a foto do carro',
      photoUrls: [tmpPath],
      tenantId: TENANT_A,
      correlationId: CORRELATION_ID,
    });

    const saved = await repo.findById(guestBookingId, TENANT_A);
    expect(saved!.beforeServicePhotoUrls).toEqual([
      `tenants/${TENANT_A}/bookings/${guestBookingId}/upload-1/photo1.jpg`,
    ]);
    expect(storageService.deletedPaths).toEqual([tmpPath]);
  });
});
