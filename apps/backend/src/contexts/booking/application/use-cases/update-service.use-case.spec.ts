import { InMemoryBookingPlatformPort } from '../../../../test/infrastructure/in-memory-booking-platform.port';
import { InMemoryStorageService } from '../../../../test/infrastructure/in-memory-storage.service';
import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';
import { InMemoryBookingRepository } from '../../../../test/repositories/booking/in-memory-booking.repository';
import { InMemoryResourceRepository } from '../../../../test/repositories/booking/in-memory-resource.repository';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import {
  BookingLineBuilder,
  BookingBuilder,
  ResourceBuilder,
  ServiceBuilder,
} from '../../../../test/builders/booking/index';
import {
  BookingDomainError,
  BookingServiceBookingModelImmutableError,
  BookingServiceHasLegsError,
  ClassResourceSlotBookingModelMismatchError,
  ServiceDeactivatedError,
  ServiceNotFoundError,
} from '../../domain/errors/booking-domain.error';
import { ServiceLeg } from '../../domain/service-leg';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { UpdateServiceUseCase } from './update-service.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000001';
const TENANT_B = '10000000-0000-4000-8000-000000000002';

describe('UpdateServiceUseCase', () => {
  let repo: InMemoryServiceRepository;
  let bookingRepo: InMemoryBookingRepository;
  let resourceRepo: InMemoryResourceRepository;
  let bookingPlatform: InMemoryBookingPlatformPort;
  let useCase: UpdateServiceUseCase;

  beforeEach(() => {
    repo = new InMemoryServiceRepository();
    bookingRepo = new InMemoryBookingRepository();
    resourceRepo = new InMemoryResourceRepository();
    bookingPlatform = new InMemoryBookingPlatformPort();
    useCase = new UpdateServiceUseCase(
      repo,
      bookingRepo,
      resourceRepo,
      bookingPlatform,
      new InMemoryTenantAdmittedTransaction(),
      new InMemoryStorageService(),
    );
  });

  it('revalidates the public pages for the service tenant', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    await repo.save(service);

    await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      name: 'Novo Nome',
    });

    expect(bookingPlatform.revalidatedTenantIds).toEqual([TENANT_A]);
  });

  it('reads the service under a row lock (findByIdForUpdate), not a plain findById', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    await repo.save(service);
    const findByIdForUpdateSpy = jest.spyOn(repo, 'findByIdForUpdate');
    const findByIdSpy = jest.spyOn(repo, 'findById');

    await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      name: 'Novo Nome',
    });

    expect(findByIdForUpdateSpy).toHaveBeenCalledWith(service.id, TENANT_A);
    expect(findByIdSpy).not.toHaveBeenCalled();
  });

  it('updates only the provided fields; unspecified fields remain unchanged', async () => {
    const service = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withName('Original')
      .withDurationMinutes(30)
      .withLoyaltyPointsValue(5)
      .build();
    await repo.save(service);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      name: 'Novo Nome',
    });

    expect(result.name).toBe('Novo Nome');
    expect(result.durationMinutes).toBe(30);
    expect(result.loyaltyPointsValue).toBe(5);
  });

  it('clears description when description is explicitly null', async () => {
    const service = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withDescription('Desc original')
      .build();
    await repo.save(service);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      description: null,
    });

    expect(result.description).toBeNull();
  });

  it('preserves description when description is omitted from dto', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).withDescription('Mantida').build();
    await repo.save(service);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      name: 'Novo Nome',
    });

    expect(result.description).toBe('Mantida');
  });

  it('returns full DTO with pt-BR formatted price', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    await repo.save(service);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      name: 'Lavagem Premium',
    });

    expect(result.price.formatted).toMatch(/^R\$/);
    expect(result.isActive).toBe(true);
  });

  it('throws ServiceNotFoundError when service does not exist', async () => {
    await expect(
      useCase.execute({
        id: 'non-existent-id',
        tenantId: TENANT_A,
        currency: 'BRL',
        locale: 'pt-BR',
        name: 'X',
      }),
    ).rejects.toThrow(ServiceNotFoundError);
  });

  it('throws ServiceNotFoundError when service belongs to a different tenant', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_B).build();
    await repo.save(service);

    await expect(
      useCase.execute({
        id: service.id,
        tenantId: TENANT_A,
        currency: 'BRL',
        locale: 'pt-BR',
        name: 'X',
      }),
    ).rejects.toThrow(ServiceNotFoundError);
  });

  it('throws ServiceDeactivatedError when updating a deactivated service', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    service.deactivate();
    await repo.save(service);

    await expect(
      useCase.execute({
        id: service.id,
        tenantId: TENANT_A,
        currency: 'BRL',
        locale: 'pt-BR',
        name: 'X',
      }),
    ).rejects.toThrow(ServiceDeactivatedError);
  });

  it('throws BookingDomainError when updated price is zero', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    await repo.save(service);

    await expect(
      useCase.execute({
        id: service.id,
        tenantId: TENANT_A,
        currency: 'BRL',
        locale: 'pt-BR',
        priceAmount: 0,
      }),
    ).rejects.toThrow(BookingDomainError);
  });

  it('updates bufferAfterMinutes when provided', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    await repo.save(service);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      bufferAfterMinutes: 15,
    });

    expect(result.bufferAfterMinutes).toBe(15);
  });

  it('accepts an explicit zero buffer and keeps it as an override', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).withBufferAfterMinutes(30).build();
    await repo.save(service);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      bufferAfterMinutes: 0,
    });

    expect(result.bufferAfterMinutes).toBe(0);
  });

  it('clears the override with null and reports the tenant default as the effective buffer', async () => {
    bookingPlatform.seedServiceBufferMinutes(TENANT_A, 40);
    const service = new ServiceBuilder().withTenantId(TENANT_A).withBufferAfterMinutes(15).build();
    await repo.save(service);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      bufferAfterMinutes: null,
    });

    expect(result.bufferAfterMinutes).toBeNull();
    expect(result.tenantDefaultBufferMinutes).toBe(40);
    expect((await repo.findById(service.id, TENANT_A))!.bufferAfterMinutes).toBeNull();
  });

  it('leaves the stored override untouched when the request omits bufferAfterMinutes', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).withBufferAfterMinutes(25).build();
    await repo.save(service);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      name: 'Renamed',
    });

    expect(result.bufferAfterMinutes).toBe(25);
  });

  it('rejects a bufferAfterMinutes update when the service has legs', async () => {
    const legs = [
      ServiceLeg.create({
        legIndex: 0,
        name: 'A',
        durationMinutes: 20,
        resourceRequirements: [
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
        ],
      }),
      ServiceLeg.create({
        legIndex: 1,
        name: 'B',
        durationMinutes: 20,
        resourceRequirements: [
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
        ],
      }),
    ];
    const service = new ServiceBuilder().withTenantId(TENANT_A).withLegs(legs).build();
    await repo.save(service);

    await expect(
      useCase.execute({
        id: service.id,
        tenantId: TENANT_A,
        currency: 'BRL',
        locale: 'pt-BR',
        bufferAfterMinutes: 15,
      }),
    ).rejects.toThrow(BookingServiceHasLegsError);
  });

  it('rejects a bookingModel change once the service has booking history', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    await repo.save(service);
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withLines([new BookingLineBuilder().withServiceId(service.id).build()])
      .build();
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({
        id: service.id,
        tenantId: TENANT_A,
        currency: 'BRL',
        locale: 'pt-BR',
        bookingModel: 'SESSION',
      }),
    ).rejects.toThrow(BookingServiceBookingModelImmutableError);
  });

  it('allows resubmitting the current bookingModel even with booking history (compare-before-validate)', async () => {
    const service = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withBookingModel('APPOINTMENT')
      .build();
    await repo.save(service);
    const booking = new BookingBuilder()
      .withTenantId(TENANT_A)
      .withLines([new BookingLineBuilder().withServiceId(service.id).build()])
      .build();
    await bookingRepo.save(booking);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      bookingModel: 'APPOINTMENT',
    });

    expect(result.bookingModel).toBe('APPOINTMENT');
  });

  it('rejects converting to SESSION without classResourceSlots', async () => {
    const service = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withBookingModel('APPOINTMENT')
      .build();
    await repo.save(service);

    await expect(
      useCase.execute({
        id: service.id,
        tenantId: TENANT_A,
        currency: 'BRL',
        locale: 'pt-BR',
        bookingModel: 'SESSION',
      }),
    ).rejects.toThrow(ClassResourceSlotBookingModelMismatchError);
  });

  it('converts to SESSION when classResourceSlots is supplied in the same request', async () => {
    const room = new ResourceBuilder().withTenantId(TENANT_A).withType(ResourceType.ROOM).build();
    await resourceRepo.save(room);
    const service = new ServiceBuilder()
      .withTenantId(TENANT_A)
      .withBookingModel('APPOINTMENT')
      .build();
    await repo.save(service);

    const result = await useCase.execute({
      id: service.id,
      tenantId: TENANT_A,
      currency: 'BRL',
      locale: 'pt-BR',
      bookingModel: 'SESSION',
      classResourceSlots: [{ type: ResourceType.ROOM, eligibleResourceIds: [room.id] }],
    });

    expect(result.bookingModel).toBe('SESSION');
  });
});
