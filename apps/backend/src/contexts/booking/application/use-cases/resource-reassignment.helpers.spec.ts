import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  BookingBuilder,
  BookingLineBuilder,
  ServiceBuilder,
} from '../../../../test/builders/booking/index';
import {
  FCE_TENANT_ID as TENANT_ID,
  FutureCommitmentFixture,
} from '../../../../test/utils/future-commitment-fixture';
import { FutureCommitmentExceptionReassignTargetInvalidError } from '../../domain/errors/future-commitment-exception.error';
import { AvailabilityService } from '../../domain/services/availability.service';
import {
  ResourceRequirement,
  ResourceRequirementSelectionMode,
} from '../../domain/resource-requirement';
import { ServiceLeg } from '../../domain/service-leg';
import { ResourceType } from '../../domain/resource.types';
import { reassignBookingResource } from './resource-reassignment.helpers';

const TIMEZONE = 'America/Sao_Paulo';

describe('reassignBookingResource', () => {
  let world: FutureCommitmentFixture;

  beforeEach(() => {
    world = new FutureCommitmentFixture();
  });

  const deps = () => ({
    resourceRepo: world.resourceRepo,
    occupancyRepo: world.occupancyRepo,
    tenantLock: world.tenantLock,
    availabilityService: new AvailabilityService(),
  });

  // A booking whose one line needs a room AND a piece of equipment (a bundle), with one occupancy
  // row on each — plus, optionally, a second room unit.
  async function seedBundle(
    options: { secondRoomUnit?: boolean; roomMode?: ResourceRequirementSelectionMode } = {},
  ) {
    const room = await world.addResource('Sala 1');
    const equipment = await world.addResource('Projetor', ResourceType.EQUIPMENT);
    const otherRoom = options.secondRoomUnit ? await world.addResource('Sala 9') : null;
    const service = new ServiceBuilder()
      .withTenantId(TENANT_ID)
      .withBufferAfterMinutes(0)
      .withResourceRequirements([
        ResourceRequirement.create({
          type: ResourceType.ROOM,
          selectionMode: options.roomMode ?? 'AUTO_ANY',
          requiredQuantity: options.secondRoomUnit ? 2 : 1,
        }),
        ResourceRequirement.create({ type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' }),
      ])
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

    const candidate = (
      resource: { id: string; type: ResourceType; name: string },
      quantityPosition: number | null,
    ) => ({
      resourceId: resource.id,
      resourceType: resource.type,
      resourceName: resource.name,
      requirementId: null,
      legIndex: null,
      quantityPosition,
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
      [
        candidate(room, otherRoom ? 1 : null),
        ...(otherRoom ? [candidate(otherRoom, 2)] : []),
        candidate(equipment, null),
      ],
      'COMMITTED',
      null,
    );
    return { booking, service, room, equipment, otherRoom };
  }

  async function occupancy(bookingLineIds: string[]) {
    return world.occupancyRepo.findOccupancyByBookingLines(TENANT_ID, bookingLineIds);
  }

  it("moves only the source resource's row and leaves a bundle's other resources untouched", async () => {
    const { booking, service, room, equipment } = await seedBundle();
    const target = await world.addResource('Sala 2');
    const lineIds = booking.lines.map((l) => l.lineId);

    const { targetResourceId } = await reassignBookingResource(deps(), {
      tenantId: TENANT_ID,
      booking,
      serviceMap: new Map([[service.id, service]]),
      sourceResourceId: room.id,
      target: { resourceId: target.id },
      timezone: TIMEZONE,
      tenantServiceBufferMinutes: 60,
    });

    expect(targetResourceId).toBe(target.id);
    const rows = await occupancy(lineIds);
    expect(rows.map((r) => r.resourceId).sort()).toEqual([target.id, equipment.id].sort());
    const moved = rows.find((r) => r.resourceId === target.id)!;
    const kept = rows.find((r) => r.resourceId === equipment.id)!;
    expect(moved.resourceName).toBe('Sala 2');
    expect(moved.startsAt).toEqual(kept.startsAt);
    expect(moved.endsAt).toEqual(kept.endsAt);
    expect(kept.resourceName).toBe('Projetor');
  });

  it("returns the target's name and discloses it when the customer chose or is shown the resource", async () => {
    const modes: ResourceRequirementSelectionMode[] = ['CUSTOMER_CHOICE', 'AUTO_ANY'];
    for (const roomMode of modes) {
      world = new FutureCommitmentFixture();
      const { booking, service, room } = await seedBundle({ roomMode });
      const target = await world.addResource('Sala 2');

      const result = await reassignBookingResource(deps(), {
        tenantId: TENANT_ID,
        booking,
        serviceMap: new Map([[service.id, service]]),
        sourceResourceId: room.id,
        target: { resourceId: target.id },
        timezone: TIMEZONE,
        tenantServiceBufferMinutes: 60,
      });

      expect(result).toEqual({
        targetResourceId: target.id,
        targetResourceName: 'Sala 2',
        disclosesResource: true,
        requirementLabel: null,
      });
    }
  });

  it('does not disclose the target for a fungible pool or a requirement with no selection', async () => {
    const modes: ResourceRequirementSelectionMode[] = ['AUTO_FUNGIBLE_POOL', 'NONE'];
    for (const roomMode of modes) {
      world = new FutureCommitmentFixture();
      const { booking, service, room } = await seedBundle({ roomMode });
      const target = await world.addResource('Sala 2');

      const result = await reassignBookingResource(deps(), {
        tenantId: TENANT_ID,
        booking,
        serviceMap: new Map([[service.id, service]]),
        sourceResourceId: room.id,
        target: { resourceId: target.id },
        timezone: TIMEZONE,
        tenantServiceBufferMinutes: 60,
      });

      expect(result.disclosesResource).toBe(false);
      expect(result.targetResourceName).toBe('Sala 2');
    }
  });

  it('does not disclose when the service no longer declares the requirement', async () => {
    const { booking, room } = await seedBundle();
    const target = await world.addResource('Sala 2');

    const result = await reassignBookingResource(deps(), {
      tenantId: TENANT_ID,
      booking,
      serviceMap: new Map(),
      sourceResourceId: room.id,
      target: { resourceId: target.id },
      timezone: TIMEZONE,
      tenantServiceBufferMinutes: 60,
    });

    expect(result.disclosesResource).toBe(false);
  });

  it('locks the candidate resources before checking them', async () => {
    const { booking, service, room } = await seedBundle();
    const target = await world.addResource('Sala 2');
    const lockSpy = jest.spyOn(world.tenantLock, 'lockResources');
    const conflictSpy = jest.spyOn(world.occupancyRepo, 'findConflictingWindows');

    await reassignBookingResource(deps(), {
      tenantId: TENANT_ID,
      booking,
      serviceMap: new Map([[service.id, service]]),
      sourceResourceId: room.id,
      target: { resourceId: target.id },
      timezone: TIMEZONE,
      tenantServiceBufferMinutes: 60,
    });

    expect(lockSpy).toHaveBeenCalledWith(TENANT_ID, [target.id]);
    expect(lockSpy.mock.invocationCallOrder[0]).toBeLessThan(
      conflictSpy.mock.invocationCallOrder[0],
    );
  });

  it('never picks a resource the booking already uses when choosing AUTO', async () => {
    const { booking, service, room, otherRoom } = await seedBundle({ secondRoomUnit: true });
    const spare = await world.addResource('Sala 3');

    const { targetResourceId } = await reassignBookingResource(deps(), {
      tenantId: TENANT_ID,
      booking,
      serviceMap: new Map([[service.id, service]]),
      sourceResourceId: room.id,
      target: { mode: 'AUTO' },
      timezone: TIMEZONE,
      tenantServiceBufferMinutes: 60,
    });

    expect(targetResourceId).toBe(spare.id);
    expect(targetResourceId).not.toBe(otherRoom!.id);
  });

  it('rejects an explicit target the booking already uses', async () => {
    const { booking, service, room, otherRoom } = await seedBundle({ secondRoomUnit: true });

    await expect(
      reassignBookingResource(deps(), {
        tenantId: TENANT_ID,
        booking,
        serviceMap: new Map([[service.id, service]]),
        sourceResourceId: room.id,
        target: { resourceId: otherRoom!.id },
        timezone: TIMEZONE,
        tenantServiceBufferMinutes: 60,
      }),
    ).rejects.toThrow(FutureCommitmentExceptionReassignTargetInvalidError);
  });

  it('rejects an unknown target resource', async () => {
    const { booking, service, room } = await seedBundle();

    await expect(
      reassignBookingResource(deps(), {
        tenantId: TENANT_ID,
        booking,
        serviceMap: new Map([[service.id, service]]),
        sourceResourceId: room.id,
        target: { resourceId: '00000000-0000-7000-8000-00000000dead' },
        timezone: TIMEZONE,
        tenantServiceBufferMinutes: 60,
      }),
    ).rejects.toThrow('does not exist');
  });

  it('rejects when the booking no longer occupies the source resource', async () => {
    const { booking, service } = await seedBundle();
    const stranger = await world.addResource('Sala 7');
    const target = await world.addResource('Sala 2');

    await expect(
      reassignBookingResource(deps(), {
        tenantId: TENANT_ID,
        booking,
        serviceMap: new Map([[service.id, service]]),
        sourceResourceId: stranger.id,
        target: { resourceId: target.id },
        timezone: TIMEZONE,
        tenantServiceBufferMinutes: 60,
      }),
    ).rejects.toThrow('no longer occupies');
  });

  it('reports "no eligible resource" for AUTO when the tenant has no other room', async () => {
    const { booking, service, room } = await seedBundle();

    await expect(
      reassignBookingResource(deps(), {
        tenantId: TENANT_ID,
        booking,
        serviceMap: new Map([[service.id, service]]),
        sourceResourceId: room.id,
        target: { mode: 'AUTO' },
        timezone: TIMEZONE,
        tenantServiceBufferMinutes: 60,
      }),
    ).rejects.toThrow('no eligible resource');
  });

  describe('gap recomputation for the target resource (M18-S10)', () => {
    async function seedSingleRoom(roomTurnover: number, serviceBuffer: number | null) {
      const room = await world.addResourceWithTurnover('Sala 1', roomTurnover);
      const service = new ServiceBuilder()
        .withTenantId(TENANT_ID)
        .withBufferAfterMinutes(serviceBuffer)
        .withResourceRequirements([
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
        ])
        .build();
      await world.serviceRepo.save(service);
      const startsAt = new Date(Date.now() + 48 * 3_600_000);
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
      const availability = new AvailabilityService();
      const gap = availability.resolveFlatGap(serviceBuffer ?? 0, roomTurnover);
      await world.occupancyRepo.assign(
        TENANT_ID,
        lineId,
        [
          {
            resourceId: room.id,
            resourceType: room.type,
            resourceName: room.name,
            requirementId: null,
            legIndex: null,
            quantityPosition: null,
            startsAt,
            endsAt: new Date(startsAt.getTime() + 3_600_000 + (gap?.minutes ?? 0) * 60_000),
            gapMinutes: gap?.minutes ?? null,
            gapSource: gap?.source ?? null,
            selectionMode: 'AUTO_ANY' as const,
            isBundleMember: false,
          },
        ],
        'COMMITTED',
        null,
      );
      return { booking, service, room, startsAt, lineId };
    }

    const reassign = (
      seed: Awaited<ReturnType<typeof seedSingleRoom>>,
      targetId: string,
      tenantServiceBufferMinutes = 60,
    ) =>
      reassignBookingResource(deps(), {
        tenantId: TENANT_ID,
        booking: seed.booking,
        serviceMap: new Map([[seed.service.id, seed.service]]),
        sourceResourceId: seed.room.id,
        target: { resourceId: targetId },
        timezone: TIMEZONE,
        tenantServiceBufferMinutes,
      });

    it("rewrites ends_at and the origin from the target's turnover when it is the larger gap", async () => {
      const seed = await seedSingleRoom(30, 0);
      const target = await world.addResourceWithTurnover('Sala 2', 15);

      await reassign(seed, target.id);

      const [row] = await occupancy([seed.lineId]);
      expect(row.resourceId).toBe(target.id);
      expect(row.endsAt).toEqual(new Date(seed.startsAt.getTime() + 75 * 60_000));
      expect(row.gapMinutes).toBe(15);
      expect(row.gapSource).toBe('RESOURCE_TURNOVER');
    });

    it('turns a turnover gap into no gap when the target has no turnover', async () => {
      const seed = await seedSingleRoom(30, 0);
      const target = await world.addResourceWithTurnover('Sala 2', 0);

      await reassign(seed, target.id);

      const [row] = await occupancy([seed.lineId]);
      expect(row.endsAt).toEqual(new Date(seed.startsAt.getTime() + 60 * 60_000));
      expect(row.gapMinutes).toBeNull();
      expect(row.gapSource).toBeNull();
    });

    it('inherits the tenant default for a service with a null buffer (TD51-S00)', async () => {
      const seed = await seedSingleRoom(0, null);
      const target = await world.addResourceWithTurnover('Sala 2', 20);

      await reassign(seed, target.id, 40);

      const [row] = await occupancy([seed.lineId]);
      expect(row.endsAt).toEqual(new Date(seed.startsAt.getTime() + 100 * 60_000));
      expect(row.gapMinutes).toBe(40);
      expect(row.gapSource).toBe('SERVICE_BUFFER');
    });

    it('does not apply the tenant default to an explicit zero override (TD51-S00)', async () => {
      const seed = await seedSingleRoom(0, 0);
      const target = await world.addResourceWithTurnover('Sala 2', 20);

      await reassign(seed, target.id, 40);

      const [row] = await occupancy([seed.lineId]);
      expect(row.gapMinutes).toBe(20);
      expect(row.gapSource).toBe('RESOURCE_TURNOVER');
    });

    it('keeps a service buffer that still dominates the target turnover', async () => {
      const seed = await seedSingleRoom(0, 60);
      const target = await world.addResourceWithTurnover('Sala 2', 20);

      await reassign(seed, target.id);

      const [row] = await occupancy([seed.lineId]);
      expect(row.endsAt).toEqual(new Date(seed.startsAt.getTime() + 120 * 60_000));
      expect(row.gapMinutes).toBe(60);
      expect(row.gapSource).toBe('SERVICE_BUFFER');
    });

    it("rebuilds a leg's window from its persisted interval plus the target's turnover, ignoring a later leg edit and the transition gap", async () => {
      const room = await world.addResourceWithTurnover('Sala 1', 0);
      const target = await world.addResourceWithTurnover('Sala 2', 10);
      const service = new ServiceBuilder()
        .withTenantId(TENANT_ID)
        .withLegs([
          ServiceLeg.create({
            legIndex: 0,
            name: 'Etapa 0',
            // Edited after the booking was made (the persisted window below is 30 minutes).
            durationMinutes: 45,
            transitionGapAfterMinutes: 20,
            resourceRequirements: [
              ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
            ],
          }),
        ])
        .build();
      await world.serviceRepo.save(service);
      const startsAt = new Date(Date.now() + 48 * 3_600_000);
      const lineId = uuidv7();
      const booking = new BookingBuilder()
        .withTenantId(TENANT_ID)
        .withScheduledAt(startsAt)
        .withLines([
          new BookingLineBuilder()
            .withLineId(lineId)
            .withTenantId(TENANT_ID)
            .withServiceId(service.id)
            .withDurationMinsAtBooking(30)
            .build(),
        ])
        .build();
      await world.bookingRepo.save(booking);
      await world.occupancyRepo.assign(
        TENANT_ID,
        lineId,
        [
          {
            resourceId: room.id,
            resourceType: room.type,
            resourceName: room.name,
            requirementId: null,
            legIndex: 0,
            quantityPosition: null,
            startsAt,
            endsAt: new Date(startsAt.getTime() + 30 * 60_000),
            gapMinutes: null,
            gapSource: null,
            selectionMode: 'AUTO_ANY' as const,
            isBundleMember: false,
          },
        ],
        'COMMITTED',
        null,
      );

      await reassignBookingResource(deps(), {
        tenantId: TENANT_ID,
        booking,
        serviceMap: new Map([[service.id, service]]),
        sourceResourceId: room.id,
        target: { resourceId: target.id },
        timezone: TIMEZONE,
        tenantServiceBufferMinutes: 60,
      });

      const [row] = await occupancy([lineId]);
      expect(row.endsAt).toEqual(new Date(startsAt.getTime() + 40 * 60_000));
      expect(row.gapMinutes).toBe(10);
      expect(row.gapSource).toBe('RESOURCE_TURNOVER');
    });

    it("refuses a target whose recomputed window collides with that target's next booking", async () => {
      const seed = await seedSingleRoom(0, 0);
      const target = await world.addResourceWithTurnover('Sala 2', 45);
      // Free for the raw hour, busy 30 minutes after it: only the recomputed 45-minute gap hits it.
      await world.occupancyRepo.assign(
        TENANT_ID,
        uuidv7(),
        [
          {
            resourceId: target.id,
            resourceType: target.type,
            resourceName: target.name,
            requirementId: null,
            legIndex: null,
            quantityPosition: null,
            startsAt: new Date(seed.startsAt.getTime() + 90 * 60_000),
            endsAt: new Date(seed.startsAt.getTime() + 150 * 60_000),
            gapMinutes: null,
            gapSource: null,
            selectionMode: 'AUTO_ANY' as const,
            isBundleMember: false,
          },
        ],
        'COMMITTED',
        null,
      );

      await expect(reassign(seed, target.id)).rejects.toThrow('busy at this time');
    });
  });

  describe('two same-type requirements (TD72)', () => {
    // One line needing a lighting kit AND a camera, both EQUIPMENT, each with its own pool of two.
    async function seedKitAndCamera(kitMode: ResourceRequirementSelectionMode = 'CUSTOMER_CHOICE') {
      const kits = [
        await world.addResource('Kit LED painel', ResourceType.EQUIPMENT),
        await world.addResource('Kit softbox', ResourceType.EQUIPMENT),
      ];
      const cameras = [
        await world.addResource('Câmera A', ResourceType.EQUIPMENT),
        await world.addResource('Câmera B', ResourceType.EQUIPMENT),
      ];
      const kit = ResourceRequirement.create({
        type: ResourceType.EQUIPMENT,
        selectionMode: kitMode,
        label: 'Kit de iluminação',
        resourcePoolIds: kits.map((r) => r.id),
      });
      const camera = ResourceRequirement.create({
        type: ResourceType.EQUIPMENT,
        selectionMode: 'AUTO_ANY',
        label: 'Câmera',
        resourcePoolIds: cameras.map((r) => r.id),
      });
      const service = new ServiceBuilder()
        .withTenantId(TENANT_ID)
        .withBufferAfterMinutes(0)
        .withResourceRequirements([kit, camera])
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
      const candidate = (resource: (typeof kits)[number], requirementId: string) => ({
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
        [candidate(kits[0], kit.id), candidate(cameras[0], camera.id)],
        'COMMITTED',
        null,
      );
      return { booking, service, kits, cameras, kit, camera };
    }

    const reassign = (
      seed: Awaited<ReturnType<typeof seedKitAndCamera>>,
      sourceResourceId: string,
      target: Parameters<typeof reassignBookingResource>[1]['target'],
    ) =>
      reassignBookingResource(deps(), {
        tenantId: TENANT_ID,
        booking: seed.booking,
        serviceMap: new Map([[seed.service.id, seed.service]]),
        sourceResourceId,
        target,
        timezone: TIMEZONE,
        tenantServiceBufferMinutes: 60,
      });

    it("draws AUTO candidates only from the source requirement's pool, never the other requirement's", async () => {
      const seed = await seedKitAndCamera();

      const result = await reassign(seed, seed.kits[0].id, { mode: 'AUTO' });

      expect(result.targetResourceId).toBe(seed.kits[1].id);
    });

    it('refuses an explicit target that sits in the other requirement’s pool', async () => {
      const seed = await seedKitAndCamera();

      await expect(
        reassign(seed, seed.kits[0].id, { resourceId: seed.cameras[1].id }),
      ).rejects.toThrow('outside the service requirement pool');
    });

    it('moves only the source row, keeps both requirement ids and leaves the other requirement untouched', async () => {
      const seed = await seedKitAndCamera();

      await reassign(seed, seed.kits[0].id, { resourceId: seed.kits[1].id });

      const rows = await world.occupancyRepo.findOccupancyByBookingLines(
        TENANT_ID,
        seed.booking.lines.map((l) => l.lineId),
      );
      expect(rows.map((r) => [r.resourceId, r.requirementId]).sort()).toEqual(
        [
          [seed.kits[1].id, seed.kit.id],
          [seed.cameras[0].id, seed.camera.id],
        ].sort(),
      );
    });

    it('reports the moved requirement’s label only when the resource is disclosed', async () => {
      const disclosed = await seedKitAndCamera('CUSTOMER_CHOICE');
      const shown = await reassign(disclosed, disclosed.kits[0].id, { mode: 'AUTO' });

      world = new FutureCommitmentFixture();
      const hidden = await seedKitAndCamera('AUTO_FUNGIBLE_POOL');
      const kept = await reassign(hidden, hidden.kits[0].id, { mode: 'AUTO' });

      expect(shown).toMatchObject({
        disclosesResource: true,
        requirementLabel: 'Kit de iluminação',
      });
      expect(kept).toMatchObject({ disclosesResource: false, requirementLabel: null });
    });
  });
});
