import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  BookingBuilder,
  BookingLineBuilder,
  FutureCommitmentExceptionBuilder,
  ServiceBuilder,
} from '../../../../test/builders/booking/index';
import {
  FCE_OTHER_TENANT_ID,
  FCE_TENANT_ID as TENANT_ID,
  FutureCommitmentFixture,
} from '../../../../test/utils/future-commitment-fixture';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { Money } from '../../../../shared/value-objects/money';
import { BookingStatus } from '../../domain/booking.aggregate';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { ListFutureCommitmentExceptionsUseCase } from './list-future-commitment-exceptions.use-case';

const STAFF_ID = '00000000-0000-7000-8000-0000000000aa';

describe('ListFutureCommitmentExceptionsUseCase', () => {
  let world: FutureCommitmentFixture;
  let useCase: ListFutureCommitmentExceptionsUseCase;

  beforeEach(() => {
    world = new FutureCommitmentFixture();
    useCase = new ListFutureCommitmentExceptionsUseCase(
      world.exceptionRepo,
      world.bookingRepo,
      world.resourceRepo,
      world.serviceRepo,
      world.occupancyRepo,
      new InMemoryTransactionManager(),
    );
  });

  async function raiseFor(resourceId: string): Promise<void> {
    await world.raise.raiseForResource({
      tenantId: TENANT_ID,
      resourceId,
      correlationId: 'corr-list-1',
    });
  }

  it("carries each entry's booking summary and the affected resource name, earliest booking first", async () => {
    const source = await world.addResource('Sala 1');
    const alternative = await world.addResource('Sala 2');
    const service = await world.addService();
    const later = await world.addBooking({ service, resource: source, startsInHours: 72 });
    const sooner = await world.addBooking({
      service,
      resource: source,
      startsInHours: 24,
      durationMins: 45,
      status: BookingStatus.PENDING,
      lockState: 'HOLD',
    });
    await raiseFor(source.id);

    const { items } = await useCase.execute({ tenantId: TENANT_ID, status: 'OPEN' });

    expect(items.map((i) => i.affectedId)).toEqual([sooner.id, later.id]);
    expect(items[0]).toEqual(
      expect.objectContaining({
        sourceType: 'RESOURCE_DEACTIVATION',
        sourceId: source.id,
        affectedType: 'BOOKING',
        status: 'OPEN',
        alternatives: [{ resourceId: alternative.id, resourceName: 'Sala 2' }],
      }),
    );
    expect(items[0].booking).toEqual({
      contactName: 'João Silva',
      scheduledAt: sooner.scheduledAt.toISOString(),
      totalDurationMins: 45,
      serviceNames: [service.name],
      status: 'PENDING',
      resourceName: 'Sala 1',
      requirementLabel: null,
      isCustomer: false,
      totalPrice: { amount: 100, currency: 'BRL' },
    });
  });

  it('names the requirement the deactivated resource fills, so two same-type resources can be told apart (TD72)', async () => {
    const kit = await world.addResource('Kit LED painel', ResourceType.EQUIPMENT);
    const camera = await world.addResource('Câmera A', ResourceType.EQUIPMENT);
    const kitRequirement = ResourceRequirement.create({
      type: ResourceType.EQUIPMENT,
      selectionMode: 'AUTO_ANY',
      label: 'Kit de iluminação',
    });
    const cameraRequirement = ResourceRequirement.create({
      type: ResourceType.EQUIPMENT,
      selectionMode: 'AUTO_ANY',
      label: 'Câmera',
    });
    const service = new ServiceBuilder()
      .withTenantId(TENANT_ID)
      .withBufferAfterMinutes(0)
      .withResourceRequirements([kitRequirement, cameraRequirement])
      .build();
    await world.serviceRepo.save(service);
    const startsAt = new Date(Date.now() + 48 * 3_600_000);
    const endsAt = new Date(startsAt.getTime() + 3_600_000);
    const lineId = uuidv7();
    const booking = new BookingBuilder()
      .withTenantId(TENANT_ID)
      .withScheduledAt(startsAt)
      .withLines([
        new BookingLineBuilder()
          .withLineId(lineId)
          .withTenantId(TENANT_ID)
          .withServiceId(service.id)
          .withDurationMinsAtBooking(60)
          .build(),
      ])
      .build();
    await world.bookingRepo.save(booking);
    const held = (resource: typeof kit, requirementId: string) => ({
      resourceId: resource.id,
      resourceType: resource.type,
      resourceName: resource.name,
      requirementId,
      legIndex: null,
      quantityPosition: null,
      startsAt,
      endsAt,
      selectionMode: 'AUTO_ANY' as const,
      isBundleMember: true,
      gapMinutes: null,
      gapSource: null,
    });
    await world.occupancyRepo.assign(
      TENANT_ID,
      lineId,
      [held(kit, kitRequirement.id), held(camera, cameraRequirement.id)],
      'COMMITTED',
      null,
    );
    world.occupancyRepo.registerBookingLine(lineId, booking.id);
    await raiseFor(camera.id);

    const { items } = await useCase.execute({ tenantId: TENANT_ID, status: 'OPEN' });

    expect(items).toHaveLength(1);
    expect(items[0].booking).toMatchObject({
      resourceName: 'Câmera A',
      requirementLabel: 'Câmera',
    });
  });

  it('stops offering an alternative that was deactivated after the entry was raised', async () => {
    const source = await world.addResource('Sala 1');
    const alternative = await world.addResource('Sala 2');
    const service = await world.addService();
    await world.addBooking({ service, resource: source, startsInHours: 24 });
    await raiseFor(source.id);
    alternative.deactivate();
    await world.resourceRepo.save(alternative);

    const { items } = await useCase.execute({ tenantId: TENANT_ID, status: 'OPEN' });

    expect(items[0].alternatives).toEqual([]);
  });

  it('offers a resource reactivated after the entry was raised (alternatives are recomputed, not stored)', async () => {
    const source = await world.addResource('Sala 1');
    const later = await world.addResource('Sala 2');
    later.deactivate();
    await world.resourceRepo.save(later);
    const service = await world.addService();
    await world.addBooking({ service, resource: source, startsInHours: 24 });
    await raiseFor(source.id);
    expect(
      (await useCase.execute({ tenantId: TENANT_ID, status: 'OPEN' })).items[0].alternatives,
    ).toEqual([]);

    later.reactivate();
    await world.resourceRepo.save(later);

    const { items } = await useCase.execute({ tenantId: TENANT_ID, status: 'OPEN' });
    expect(items[0].alternatives).toEqual([{ resourceId: later.id, resourceName: 'Sala 2' }]);
  });

  it('drops an alternative that another booking has taken at that time since the entry was raised', async () => {
    const source = await world.addResource('Sala 1');
    const alternative = await world.addResource('Sala 2');
    const service = await world.addService();
    await world.addBooking({ service, resource: source, startsInHours: 24 });
    await raiseFor(source.id);
    await world.addBooking({ service, resource: alternative, startsInHours: 24 });

    const { items } = await useCase.execute({ tenantId: TENANT_ID, status: 'OPEN' });

    expect(items[0].alternatives).toEqual([]);
  });

  it("flags a registered customer's booking and carries its total price (the queue card's pills and price)", async () => {
    const source = await world.addResource('Sala 1');
    const service = await world.addService();
    await world.addBooking({
      service,
      resource: source,
      customerId: '00000000-0000-7000-8000-0000000000c1',
      totalPrice: Money.from(250.5, 'BRL'),
    });
    await world.addBooking({ service, resource: source, startsInHours: 72 });
    await raiseFor(source.id);

    const { items } = await useCase.execute({ tenantId: TENANT_ID, status: 'OPEN' });

    expect(items[0].booking).toMatchObject({
      isCustomer: true,
      totalPrice: { amount: 250.5, currency: 'BRL' },
    });
    expect(items[1].booking).toMatchObject({ isCustomer: false });
  });

  it('filters by status', async () => {
    const source = await world.addResource('Sala 1');
    const service = await world.addService();
    await world.addBooking({ service, resource: source, startsInHours: 24 });
    await world.addBooking({ service, resource: source, startsInHours: 48 });
    await raiseFor(source.id);
    const [first] = await world.exceptionRepo.findByTenant(TENANT_ID);
    first.dismiss(STAFF_ID, 'no action', 'corr-list-1');
    await world.exceptionRepo.save(first);

    const open = await useCase.execute({ tenantId: TENANT_ID, status: 'OPEN' });
    const dismissed = await useCase.execute({ tenantId: TENANT_ID, status: 'DISMISSED' });
    const all = await useCase.execute({ tenantId: TENANT_ID });

    expect(open.items).toHaveLength(1);
    expect(dismissed.items.map((i) => i.id)).toEqual([first.id]);
    expect(all.items).toHaveLength(2);
  });

  it('returns a null booking summary when the booking cannot be read, sorted last', async () => {
    const source = await world.addResource('Sala 1');
    const service = await world.addService();
    await world.addBooking({ service, resource: source, startsInHours: 24 });
    await raiseFor(source.id);
    const [existing] = await world.exceptionRepo.findByTenant(TENANT_ID);
    const dangling = new FutureCommitmentExceptionBuilder()
      .withTenantId(TENANT_ID)
      .withSourceId(source.id)
      .build();
    world.exceptionRepo.seed(dangling);

    const { items } = await useCase.execute({ tenantId: TENANT_ID });

    expect(items.map((i) => i.id)).toEqual([existing.id, dangling.id]);
    expect(items[1].booking).toBeNull();
  });

  describe('affectedBookingId (M23-S46 — the booking detail’s decision panel)', () => {
    it('returns only that booking’s OPEN entries, one per deactivated resource, with their alternatives', async () => {
      const room = await world.addResource('Sala 1');
      const projector = await world.addResource('Projetor 1');
      const spareRoom = await world.addResource('Sala 2');
      const service = await world.addService();
      const bundle = await world.addBooking({
        service,
        resource: room,
        alsoHeld: [projector],
        startsInHours: 24,
      });
      const elsewhere = await world.addResource('Sala 3');
      const other = await world.addBooking({ service, resource: elsewhere, startsInHours: 48 });
      await raiseFor(room.id);
      await raiseFor(projector.id);
      await raiseFor(elsewhere.id);

      const { items } = await useCase.execute({
        tenantId: TENANT_ID,
        status: 'OPEN',
        affectedBookingId: bundle.id,
      });

      expect(items.map((i) => i.affectedId)).toEqual([bundle.id, bundle.id]);
      expect(items.map((i) => i.sourceId).sort()).toEqual([room.id, projector.id].sort());
      const roomEntry = items.find((i) => i.sourceId === room.id)!;
      expect(roomEntry.alternatives).toContainEqual({
        resourceId: spareRoom.id,
        resourceName: 'Sala 2',
      });
      expect(items.some((i) => i.affectedId === other.id)).toBe(false);
    });

    it('returns an empty list for an unmarked booking and for another tenant’s caller', async () => {
      const source = await world.addResource('Sala 1');
      const untouched = await world.addResource('Sala 2');
      const service = await world.addService();
      const marked = await world.addBooking({ service, resource: source, startsInHours: 24 });
      const plain = await world.addBooking({ service, resource: untouched, startsInHours: 48 });
      await raiseFor(source.id);

      const unmarked = await useCase.execute({
        tenantId: TENANT_ID,
        status: 'OPEN',
        affectedBookingId: plain.id,
      });
      const otherTenant = await useCase.execute({
        tenantId: FCE_OTHER_TENANT_ID,
        status: 'OPEN',
        affectedBookingId: marked.id,
      });

      expect(unmarked.items).toEqual([]);
      expect(otherTenant.items).toEqual([]);
    });
  });

  it('never lists another tenant’s entries (tenant isolation)', async () => {
    const source = await world.addResource('Sala 1');
    const service = await world.addService();
    await world.addBooking({ service, resource: source });
    await raiseFor(source.id);

    const { items } = await useCase.execute({ tenantId: FCE_OTHER_TENANT_ID });

    expect(items).toEqual([]);
  });
});
