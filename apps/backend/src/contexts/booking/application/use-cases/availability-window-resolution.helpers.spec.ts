import { toPlainAvailabilityLines } from './availability-lines.helpers';
import { ScheduleClosureBuilder, ServiceBuilder } from '../../../../test/builders/booking/index';
import { ResourceBuilder } from '../../../../test/builders/booking/resource.builder';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { InMemoryResourceRepository } from '../../../../test/repositories/booking/in-memory-resource.repository';
import { InMemoryScheduleClosureRepository } from '../../../../test/repositories/booking/in-memory-schedule-closure.repository';
import { InMemoryScheduleOpeningRepository } from '../../../../test/repositories/booking/in-memory-schedule-opening.repository';
import type { BusinessHours } from '../../../../shared/value-objects/business-hours.vo';
import { BookingServiceResourceTypeUnavailableError } from '../../domain/errors/booking-domain.error';
import { AvailabilityService } from '../../domain/services/availability.service';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { ServiceLeg } from '../../domain/service-leg';
import { createWindowResolutionContext } from './availability-window-candidates.helpers';
import { loadHoursGate, toHoursSource } from './booking-hours-gate.helpers';
import { resolveRequirementGroup } from './resource-requirement-group.helpers';
import { findUsableResourceIds } from './resource-requirement-resolution.helpers';
import type { ResolutionContext } from './resource-resolution-context.helpers';
import {
  isBookingWindowAvailable,
  resolveAvailabilityRequirementWindows,
  ResourceAvailabilityContext,
} from './availability-window-resolution.helpers';

const TENANT_ID = '00000000-0000-7000-8000-000000000001';
const CANDIDATE_START = new Date('2026-06-01T10:00:00.000Z');
const OPEN_ALL_DAY_UTC: BusinessHours = {
  timezone: 'UTC',
  monday: { open: '00:00', close: '23:59' },
  tuesday: null,
  wednesday: null,
  thursday: null,
  friday: null,
  saturday: null,
  sunday: null,
};

describe('resolveAvailabilityRequirementWindows', () => {
  let resourceRepo: InMemoryResourceRepository;
  let availabilityService: AvailabilityService;

  beforeEach(() => {
    resourceRepo = new InMemoryResourceRepository();
    availabilityService = new AvailabilityService();
  });

  it('resolves candidateResourceIds from resourcePoolIds, restricted to the active subset', async () => {
    const active = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.ROOM)
      .build();
    await resourceRepo.save(active);
    const inactive = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.ROOM)
      .build();
    inactive.deactivate();
    await resourceRepo.save(inactive);
    const service = new ServiceBuilder()
      .withDurationMinutes(30)
      .withResourceRequirements([
        ResourceRequirement.create({
          type: ResourceType.ROOM,
          selectionMode: 'CUSTOMER_CHOICE',
          resourcePoolIds: [active.id, inactive.id],
        }),
      ])
      .build();

    const entries = (
      await resolveAvailabilityRequirementWindows(
        CANDIDATE_START,
        toPlainAvailabilityLines([service]),
        createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      )
    ).flat();

    expect(entries).toHaveLength(1);
    expect(entries[0].map((c) => c.resourceId)).toEqual([active.id]);
  });

  it('excludes a resourcePoolIds member whose type has since changed away from the requirement', async () => {
    const matching = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.ROOM)
      .build();
    await resourceRepo.save(matching);
    const retyped = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.EQUIPMENT)
      .build();
    await resourceRepo.save(retyped);
    const service = new ServiceBuilder()
      .withDurationMinutes(30)
      .withResourceRequirements([
        ResourceRequirement.create({
          type: ResourceType.ROOM,
          selectionMode: 'CUSTOMER_CHOICE',
          resourcePoolIds: [matching.id, retyped.id],
        }),
      ])
      .build();

    const entries = (
      await resolveAvailabilityRequirementWindows(
        CANDIDATE_START,
        toPlainAvailabilityLines([service]),
        createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      )
    ).flat();

    expect(entries).toHaveLength(1);
    expect(entries[0].map((c) => c.resourceId)).toEqual([matching.id]);
  });

  it("carries a fungible requirement's requiredQuantity onto every one of its candidates", async () => {
    const roomA = new ResourceBuilder().withTenantId(TENANT_ID).withType(ResourceType.ROOM).build();
    await resourceRepo.save(roomA);
    const roomB = new ResourceBuilder().withTenantId(TENANT_ID).withType(ResourceType.ROOM).build();
    await resourceRepo.save(roomB);
    const service = new ServiceBuilder()
      .withDurationMinutes(30)
      .withResourceRequirements([
        ResourceRequirement.create({
          type: ResourceType.ROOM,
          selectionMode: 'AUTO_FUNGIBLE_POOL',
          requiredQuantity: 2,
        }),
      ])
      .build();

    const entries = (
      await resolveAvailabilityRequirementWindows(
        CANDIDATE_START,
        toPlainAvailabilityLines([service]),
        createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      )
    ).flat();

    expect(entries[0]).toHaveLength(2);
    expect(entries[0].every((c) => c.requiredQuantity === 2)).toBe(true);
  });

  it('falls back to every active resource of the type when resourcePoolIds is unset', async () => {
    const room = new ResourceBuilder().withTenantId(TENANT_ID).withType(ResourceType.ROOM).build();
    await resourceRepo.save(room);
    const service = new ServiceBuilder()
      .withDurationMinutes(30)
      .withBufferAfterMinutes(0)
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
      ])
      .build();

    const entries = (
      await resolveAvailabilityRequirementWindows(
        CANDIDATE_START,
        toPlainAvailabilityLines([service]),
        createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      )
    ).flat();

    expect(entries[0]).toEqual([
      {
        resourceId: room.id,
        startsAt: CANDIDATE_START,
        endsAt: new Date('2026-06-01T10:30:00.000Z'),
        requiredQuantity: 1,
        fixed: false,
      },
    ]);
  });

  it('marks the first eligible resources of a NONE requirement as fixed, flat and per leg', async () => {
    const first = new ResourceBuilder().withTenantId(TENANT_ID).withType(ResourceType.ROOM).build();
    const second = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.ROOM)
      .build();
    await resourceRepo.save(first);
    await resourceRepo.save(second);
    const none = () =>
      ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'NONE' });
    const flat = new ServiceBuilder()
      .withDurationMinutes(30)
      .withResourceRequirements([none()])
      .build();
    const legged = new ServiceBuilder()
      .withLegs([
        ServiceLeg.create({
          legIndex: 0,
          name: 'Etapa 1',
          durationMinutes: 20,
          resourceRequirements: [none()],
          transitionGapAfterMinutes: 0,
        }),
      ])
      .build();
    const fixedOf = async (service: typeof flat) =>
      (
        await resolveAvailabilityRequirementWindows(
          CANDIDATE_START,
          toPlainAvailabilityLines([service]),
          createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
        )
      )
        .flat()[0]
        .map((candidate) => [candidate.resourceId, candidate.fixed]);

    const expected = [
      [first.id, true],
      [second.id, false],
    ];
    expect(await fixedOf(flat)).toEqual(expected);
    expect(await fixedOf(legged)).toEqual(expected);
  });

  it('resolves to an empty candidate list when no active resource of the type exists', async () => {
    const service = new ServiceBuilder()
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' }),
      ])
      .build();

    const entries = (
      await resolveAvailabilityRequirementWindows(
        CANDIDATE_START,
        toPlainAvailabilityLines([service]),
        createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      )
    ).flat();

    expect(entries).toEqual([[]]);
  });

  it('sequences multiple services back-to-back with a cursor, each with its own window', async () => {
    const room = new ResourceBuilder().withTenantId(TENANT_ID).withType(ResourceType.ROOM).build();
    await resourceRepo.save(room);
    const equipment = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.EQUIPMENT)
      .build();
    await resourceRepo.save(equipment);
    const serviceA = new ServiceBuilder()
      .withDurationMinutes(30)
      .withBufferAfterMinutes(0)
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
      ])
      .build();
    const serviceB = new ServiceBuilder()
      .withDurationMinutes(20)
      .withBufferAfterMinutes(0)
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' }),
      ])
      .build();

    const entries = (
      await resolveAvailabilityRequirementWindows(
        CANDIDATE_START,
        toPlainAvailabilityLines([serviceA, serviceB]),
        createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      )
    ).flat();

    expect(entries).toHaveLength(2);
    expect(entries[0][0]).toMatchObject({
      resourceId: room.id,
      startsAt: CANDIDATE_START,
      endsAt: new Date('2026-06-01T10:30:00.000Z'),
    });
    // serviceB starts exactly where serviceA ended — 10:30, not 10:00.
    expect(entries[1][0]).toMatchObject({
      resourceId: equipment.id,
      startsAt: new Date('2026-06-01T10:30:00.000Z'),
      endsAt: new Date('2026-06-01T10:50:00.000Z'),
    });
  });

  it("applies the last-line buffer/turnover gap only to the final line's own window", async () => {
    const room = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.ROOM)
      .withTurnoverMinutes(5)
      .build();
    await resourceRepo.save(room);
    const serviceA = new ServiceBuilder()
      .withDurationMinutes(30)
      .withBufferAfterMinutes(10)
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
      ])
      .build();
    const serviceB = new ServiceBuilder()
      .withDurationMinutes(20)
      .withBufferAfterMinutes(10)
      .withResourceRequirements([
        ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
      ])
      .build();

    const entries = (
      await resolveAvailabilityRequirementWindows(
        CANDIDATE_START,
        toPlainAvailabilityLines([serviceA, serviceB]),
        createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      )
    ).flat();

    // First line: no gap applied (not the last line) — ends exactly at +30min.
    expect(entries[0][0].endsAt).toEqual(new Date('2026-06-01T10:30:00.000Z'));
    // Last line: max(buffer 10, turnover 5) = 10min gap applied at the very end.
    expect(entries[1][0].endsAt).toEqual(new Date('2026-06-01T11:00:00.000Z'));
  });

  it('resolves each leg to its own computeLegSpans-derived window for a legged service', async () => {
    const room = new ResourceBuilder().withTenantId(TENANT_ID).withType(ResourceType.ROOM).build();
    await resourceRepo.save(room);
    const equipment = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.EQUIPMENT)
      .build();
    await resourceRepo.save(equipment);
    const legged = new ServiceBuilder()
      .withLegs([
        ServiceLeg.create({
          legIndex: 0,
          name: 'Etapa 1',
          durationMinutes: 20,
          resourceRequirements: [
            ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
          ],
          transitionGapAfterMinutes: 0,
        }),
        ServiceLeg.create({
          legIndex: 1,
          name: 'Etapa 2',
          durationMinutes: 15,
          resourceRequirements: [
            ResourceRequirement.create({ type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' }),
          ],
          transitionGapAfterMinutes: 0,
        }),
      ])
      .build();

    const entries = (
      await resolveAvailabilityRequirementWindows(
        CANDIDATE_START,
        toPlainAvailabilityLines([legged]),
        createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      )
    ).flat();

    expect(entries).toHaveLength(2);
    expect(entries[0][0]).toMatchObject({
      resourceId: room.id,
      startsAt: CANDIDATE_START,
      endsAt: new Date('2026-06-01T10:20:00.000Z'),
    });
    // Leg 1 starts right after leg 0 ends (no transition gap) — 10:20, not 10:00.
    expect(entries[1][0]).toMatchObject({
      resourceId: equipment.id,
      startsAt: new Date('2026-06-01T10:20:00.000Z'),
      endsAt: new Date('2026-06-01T10:35:00.000Z'),
    });
  });

  it("gives each of a leg's pool candidates its own turnover, not the pool's maximum", async () => {
    const lowTurnover = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.ROOM)
      .withTurnoverMinutes(0)
      .build();
    const highTurnover = new ResourceBuilder()
      .withTenantId(TENANT_ID)
      .withType(ResourceType.ROOM)
      .withTurnoverMinutes(60)
      .build();
    await resourceRepo.save(lowTurnover);
    await resourceRepo.save(highTurnover);
    const legged = new ServiceBuilder()
      .withLegs([
        ServiceLeg.create({
          legIndex: 0,
          name: 'Etapa 1',
          durationMinutes: 20,
          resourceRequirements: [
            ResourceRequirement.create({
              type: ResourceType.ROOM,
              selectionMode: 'CUSTOMER_CHOICE',
              resourcePoolIds: [lowTurnover.id, highTurnover.id],
            }),
          ],
          transitionGapAfterMinutes: 0,
        }),
      ])
      .build();

    const entries = (
      await resolveAvailabilityRequirementWindows(
        CANDIDATE_START,
        toPlainAvailabilityLines([legged]),
        createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      )
    ).flat();

    const [candidates] = entries;
    const lowCandidate = candidates.find((c) => c.resourceId === lowTurnover.id)!;
    const highCandidate = candidates.find((c) => c.resourceId === highTurnover.id)!;
    // Neither candidate is forced onto the pool-wide max (60min) — each keeps its own gap.
    expect(lowCandidate.endsAt).toEqual(new Date('2026-06-01T10:20:00.000Z'));
    expect(highCandidate.endsAt).toEqual(new Date('2026-06-01T11:20:00.000Z'));
  });
});

describe('isBookingWindowAvailable', () => {
  let resourceRepo: InMemoryResourceRepository;
  let availabilityService: AvailabilityService;

  beforeEach(() => {
    resourceRepo = new InMemoryResourceRepository();
    availabilityService = new AvailabilityService();
  });

  function contextFor(
    resourceId: string,
    resourcesById: Map<string, ReturnType<ResourceBuilder['build']>>,
    occupiedResourceIds: Set<string>,
  ): ResourceAvailabilityContext {
    const resource = resourcesById.get(resourceId) ?? null;
    return {
      resource,
      closures: [],
      tenantOpening: null,
      resourceOpening: null,
      occupancy: occupiedResourceIds.has(resourceId)
        ? [
            {
              resourceId,
              startsAt: new Date('2026-06-01T09:00:00.000Z'),
              endsAt: new Date('2026-06-01T12:00:00.000Z'),
            },
          ]
        : [],
    };
  }

  it('requires requiredQuantity distinct free candidates, not just one, for a fungible pool requirement', async () => {
    const roomA = new ResourceBuilder().withTenantId(TENANT_ID).withType(ResourceType.ROOM).build();
    const roomB = new ResourceBuilder().withTenantId(TENANT_ID).withType(ResourceType.ROOM).build();
    await resourceRepo.save(roomA);
    await resourceRepo.save(roomB);
    const resourcesById = new Map([
      [roomA.id, roomA],
      [roomB.id, roomB],
    ]);
    const service = new ServiceBuilder()
      .withDurationMinutes(30)
      .withResourceRequirements([
        ResourceRequirement.create({
          type: ResourceType.ROOM,
          selectionMode: 'AUTO_FUNGIBLE_POOL',
          requiredQuantity: 2,
        }),
      ])
      .build();
    const deps = {
      availabilityService,
      windowContext: createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
      date: '2026-06-01',
      businessHours: OPEN_ALL_DAY_UTC,
    };

    const onlyOneFree = await isBookingWindowAvailable(
      {
        ...deps,
        loadResourceContext: (id) =>
          Promise.resolve(contextFor(id, resourcesById, new Set([roomB.id]))),
      },
      toPlainAvailabilityLines([service]),
      CANDIDATE_START,
      new Map(),
    );
    expect(onlyOneFree).toBe(false);

    const bothFree = await isBookingWindowAvailable(
      {
        ...deps,
        loadResourceContext: (id) => Promise.resolve(contextFor(id, resourcesById, new Set())),
      },
      toPlainAvailabilityLines([service]),
      CANDIDATE_START,
      new Map(),
    );
    expect(bothFree).toBe(true);
  });

  describe('an overlap group of several same-type requirements (TD72)', () => {
    const equipment = (label: string, pool?: string[]) =>
      ResourceRequirement.create({
        type: ResourceType.EQUIPMENT,
        selectionMode: 'AUTO_ANY',
        label,
        resourcePoolIds: pool ?? null,
      });

    const bound = (label: string, pool?: string[]) =>
      ResourceRequirement.create({
        type: ResourceType.EQUIPMENT,
        selectionMode: 'NONE',
        label,
        resourcePoolIds: pool ?? null,
      });

    async function seedKit(): Promise<{
      first: ReturnType<ResourceBuilder['build']>;
      second: ReturnType<ResourceBuilder['build']>;
      resourcesById: Map<string, ReturnType<ResourceBuilder['build']>>;
    }> {
      const first = new ResourceBuilder()
        .withTenantId(TENANT_ID)
        .withType(ResourceType.EQUIPMENT)
        .build();
      const second = new ResourceBuilder()
        .withTenantId(TENANT_ID)
        .withType(ResourceType.EQUIPMENT)
        .build();
      await resourceRepo.save(first);
      await resourceRepo.save(second);
      return {
        first,
        second,
        resourcesById: new Map([
          [first.id, first],
          [second.id, second],
        ]),
      };
    }

    const available = (
      requirements: ResourceRequirement[],
      resourcesById: Map<string, ReturnType<ResourceBuilder['build']>>,
      occupied: string[],
    ) => {
      const service = new ServiceBuilder()
        .withDurationMinutes(30)
        .withResourceRequirements(requirements)
        .build();
      return isBookingWindowAvailable(
        {
          availabilityService,
          windowContext: createWindowResolutionContext(
            resourceRepo,
            availabilityService,
            TENANT_ID,
            0,
          ),
          date: '2026-06-01',
          businessHours: OPEN_ALL_DAY_UTC,
          loadResourceContext: (id) =>
            Promise.resolve(contextFor(id, resourcesById, new Set(occupied))),
        },
        toPlainAvailabilityLines([service]),
        CANDIDATE_START,
        new Map(),
      );
    };

    it('is unavailable when two requirements both need the only free resource', async () => {
      const { second, resourcesById } = await seedKit();

      const result = await available([equipment('Lighting'), equipment('Camera')], resourcesById, [
        second.id,
      ]);

      expect(result).toBe(false);
    });

    it('is available when each requirement can have its own free resource', async () => {
      const { resourcesById } = await seedKit();

      expect(await available([equipment('Lighting'), equipment('Camera')], resourcesById, [])).toBe(
        true,
      );
    });

    it('re-routes the flexible requirement to the other resource when the narrow one needs this one', async () => {
      const { first, resourcesById } = await seedKit();

      const result = await available(
        [equipment('Flexible'), equipment('Narrow', [first.id])],
        resourcesById,
        [],
      );

      expect(result).toBe(true);
    });

    // The write path binds a NONE requirement to its first eligible resource and never moves it
    // (resource-requirement-group.helpers.spec.ts runs the same fixtures through the booking write).
    it('does not offer a slot that needs a NONE requirement moved off its first eligible resource', async () => {
      const { first, resourcesById } = await seedKit();

      const result = await available(
        [bound('Bound'), equipment('Narrow', [first.id])],
        resourcesById,
        [],
      );

      expect(result).toBe(false);
    });

    it('offers the slot when the other requirement can take the resource the NONE one leaves', async () => {
      const { second, resourcesById } = await seedKit();

      const result = await available(
        [bound('Bound'), equipment('Narrow', [second.id])],
        resourcesById,
        [],
      );

      expect(result).toBe(true);
    });

    it('does not offer the slot when the resource a NONE requirement is bound to is busy, though another is free', async () => {
      const { first, second, resourcesById } = await seedKit();
      const spare = new ResourceBuilder()
        .withTenantId(TENANT_ID)
        .withType(ResourceType.EQUIPMENT)
        .build();
      await resourceRepo.save(spare);
      resourcesById.set(spare.id, spare);

      const result = await available(
        [bound('Bound'), equipment('Narrow', [second.id])],
        resourcesById,
        [first.id],
      );

      expect(result).toBe(false);
    });

    it('binds a pooled NONE requirement in the write order, not in the pool order', async () => {
      const { first, second, resourcesById } = await seedKit();

      const result = await available(
        [bound('Bound', [second.id, first.id]), equipment('Narrow', [first.id])],
        resourcesById,
        [],
      );

      expect(result).toBe(false);
    });

    it('is unavailable when both requirements are limited to the same single resource', async () => {
      const { first, resourcesById } = await seedKit();

      const result = await available(
        [equipment('Lighting', [first.id]), equipment('Camera', [first.id])],
        resourcesById,
        [],
      );

      expect(result).toBe(false);
    });
  });

  // The same resources, hours and bookings go through the availability read and the booking write's
  // group resolution; a slot is offered exactly when the booking can fill it (every chosen resource
  // free and open for its window).
  describe('the read verdict equals the write verdict on one mixed fixture (TD72)', () => {
    // Every weekday open, so the fixture's day (a week from now: a closure cannot be set in the past)
    // can be any day of the week.
    const OPEN_EVERY_DAY_UTC: BusinessHours = {
      timezone: 'UTC',
      monday: { open: '00:00', close: '23:59' },
      tuesday: { open: '00:00', close: '23:59' },
      wednesday: { open: '00:00', close: '23:59' },
      thursday: { open: '00:00', close: '23:59' },
      friday: { open: '00:00', close: '23:59' },
      saturday: { open: '00:00', close: '23:59' },
      sunday: { open: '00:00', close: '23:59' },
    };
    type Mode = 'AUTO_ANY' | 'AUTO_FUNGIBLE_POOL' | 'NONE';
    // Pools name resources by position in the fixture: 0 free, 1 busy, 2 closed, 3 free.
    interface Spec {
      mode: Mode;
      pool?: number[];
      quantity?: number;
    }

    async function seedFixture() {
      const resources = [0, 1, 2, 3].map((index) =>
        new ResourceBuilder()
          .withTenantId(TENANT_ID)
          .withType(ResourceType.EQUIPMENT)
          .withName(`Unit ${index}`)
          .build(),
      );
      for (const resource of resources) await resourceRepo.save(resource);
      const occupancyRepo = new InMemoryResourceOccupancyRepository();
      const day = new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString().slice(0, 10);
      const at = (time: string) => new Date(`${day}T${time}:00.000Z`);
      const busyWindow = { startsAt: at('09:00'), endsAt: at('12:00') };
      occupancyRepo.seed(TENANT_ID, 'held-line', {
        resourceId: resources[1].id,
        ...busyWindow,
        resourceType: ResourceType.EQUIPMENT,
        resourceName: resources[1].name,
        requirementId: null,
        legIndex: null,
        quantityPosition: null,
        gapMinutes: null,
        gapSource: null,
        selectionMode: 'AUTO_ANY',
        isBundleMember: false,
      });
      const closure = new ScheduleClosureBuilder()
        .withTenantId(TENANT_ID)
        .withResourceId(resources[2].id)
        .withDate(day)
        .build();
      const closureRepo = new InMemoryScheduleClosureRepository();
      await closureRepo.save(closure);
      return {
        resources,
        occupancyRepo,
        closureRepo,
        closure,
        busyWindow,
        day,
        candidateStart: at('10:00'),
        candidateEnd: at('10:30'),
      };
    }

    const requirementsOf = (specs: Spec[], resources: { id: string }[]) =>
      specs.map((spec, index) =>
        ResourceRequirement.create({
          type: ResourceType.EQUIPMENT,
          selectionMode: spec.mode,
          label: `Requirement ${index}`,
          requiredQuantity: spec.quantity ?? 1,
          resourcePoolIds: spec.pool ? spec.pool.map((position) => resources[position].id) : null,
        }),
      );

    type Fixture = Awaited<ReturnType<typeof seedFixture>>;

    async function readVerdict(fixture: Fixture, specs: Spec[]): Promise<boolean> {
      const { resources, closure, busyWindow, day, candidateStart } = fixture;
      const byId = new Map(resources.map((resource) => [resource.id, resource]));
      const service = new ServiceBuilder()
        .withDurationMinutes(30)
        .withResourceRequirements(requirementsOf(specs, resources))
        .build();
      return isBookingWindowAvailable(
        {
          availabilityService,
          windowContext: createWindowResolutionContext(
            resourceRepo,
            availabilityService,
            TENANT_ID,
            0,
          ),
          date: day,
          businessHours: OPEN_EVERY_DAY_UTC,
          loadResourceContext: (id) =>
            Promise.resolve({
              resource: byId.get(id) ?? null,
              closures: closure.resourceId === id ? [closure] : [],
              tenantOpening: null,
              resourceOpening: null,
              occupancy: id === resources[1].id ? [{ resourceId: id, ...busyWindow }] : [],
            }),
        },
        toPlainAvailabilityLines([service]),
        candidateStart,
        new Map(),
      );
    }

    async function writeVerdict(fixture: Fixture, specs: Spec[]): Promise<boolean> {
      const { resources, occupancyRepo, closureRepo, candidateStart, candidateEnd } = fixture;
      const ctx: ResolutionContext = {
        resourceRepo,
        availabilityService,
        occupancyRepo,
        tenantId: TENANT_ID,
        timezone: 'UTC',
        resourceCache: new Map(),
        activeResourcesByType: new Map(),
        excludeBookingLineIds: [],
        hoursGate: await loadHoursGate({
          source: toHoursSource(
            closureRepo,
            new InMemoryScheduleOpeningRepository(),
            OPEN_EVERY_DAY_UTC,
          ),
          availabilityService,
          tenantId: TENANT_ID,
          resourceIds: resources.map((resource) => resource.id),
          scheduledAt: candidateStart,
          totalDurationMinutes: 30,
        }),
      };
      const window = {
        windowStart: candidateStart,
        windowEnd: candidateEnd,
        effectiveGapMinutes: () => 0,
      };
      try {
        const chosen = (
          await resolveRequirementGroup(
            requirementsOf(specs, resources).map((requirement) => ({
              requirement,
              chosenResourceIds: [],
            })),
            ctx,
            window,
          )
        ).flat();
        const usable = await findUsableResourceIds(chosen, ctx, window);
        return chosen.every((resource) => usable.has(resource.id));
      } catch (error) {
        if (error instanceof BookingServiceResourceTypeUnavailableError) return false;
        throw error;
      }
    }

    it.each<[string, Spec[], boolean]>([
      [
        'two automatic requirements, two free resources',
        [{ mode: 'AUTO_ANY' }, { mode: 'AUTO_ANY' }],
        true,
      ],
      [
        'one requirement limited to the busy and the closed resource',
        [{ mode: 'AUTO_ANY', pool: [1, 2] }, { mode: 'AUTO_ANY' }],
        false,
      ],
      [
        'the narrow requirement needs the only free resource the wide one can use',
        [
          { mode: 'AUTO_ANY', pool: [0, 1] },
          { mode: 'AUTO_ANY', pool: [0] },
        ],
        false,
      ],
      [
        'the wide requirement can move to the other free resource',
        [
          { mode: 'AUTO_ANY', pool: [0, 3] },
          { mode: 'AUTO_ANY', pool: [0] },
        ],
        true,
      ],
      [
        'a fungible pair and one more need three free resources, two exist',
        [{ mode: 'AUTO_FUNGIBLE_POOL', quantity: 2 }, { mode: 'AUTO_ANY' }],
        false,
      ],
      [
        'a NONE requirement bound to the resource another requirement needs',
        [{ mode: 'NONE' }, { mode: 'AUTO_ANY', pool: [0] }],
        false,
      ],
      [
        'a NONE requirement leaves the other free resource to its neighbour',
        [{ mode: 'NONE' }, { mode: 'AUTO_ANY', pool: [3] }],
        true,
      ],
      [
        'a NONE requirement bound to a busy resource while another is free',
        [
          { mode: 'NONE', pool: [1, 0] },
          { mode: 'AUTO_ANY', pool: [0] },
        ],
        false,
      ],
    ])('%s', async (_name, specs, expected) => {
      const fixture = await seedFixture();

      expect(await readVerdict(fixture, specs)).toBe(expected);
      expect(await writeVerdict(fixture, specs)).toBe(expected);
    });
  });

  describe('WindowResolutionContext sharing (M23-S29)', () => {
    const availabilityService = new AvailabilityService();
    const LATER_START = new Date('2026-06-01T10:00:00.000Z');

    it('loads a requirement candidate set once across candidate starts that share one context', async () => {
      const resourceRepo = new InMemoryResourceRepository();
      await resourceRepo.save(
        new ResourceBuilder().withTenantId(TENANT_ID).withType(ResourceType.ROOM).build(),
      );
      const service = new ServiceBuilder()
        .withDurationMinutes(30)
        .withResourceRequirements([
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
        ])
        .build();
      const findByTenant = jest.spyOn(resourceRepo, 'findByTenant');
      const ctx = createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0);
      const lines = toPlainAvailabilityLines([service]);

      await Promise.all(
        [CANDIDATE_START, LATER_START].map((start) =>
          resolveAvailabilityRequirementWindows(start, lines, ctx),
        ),
      );

      expect(findByTenant).toHaveBeenCalledTimes(1);
    });

    it('keeps every requirement entry in line order when lines are resolved concurrently', async () => {
      const resourceRepo = new InMemoryResourceRepository();
      const room = new ResourceBuilder()
        .withTenantId(TENANT_ID)
        .withType(ResourceType.ROOM)
        .build();
      const equipment = new ResourceBuilder()
        .withTenantId(TENANT_ID)
        .withType(ResourceType.EQUIPMENT)
        .build();
      await resourceRepo.save(room);
      await resourceRepo.save(equipment);
      const roomService = new ServiceBuilder()
        .withDurationMinutes(30)
        .withResourceRequirements([
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
        ])
        .build();
      const equipmentService = new ServiceBuilder()
        .withDurationMinutes(45)
        .withResourceRequirements([
          ResourceRequirement.create({ type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' }),
        ])
        .build();

      const entries = (
        await resolveAvailabilityRequirementWindows(
          CANDIDATE_START,
          toPlainAvailabilityLines([roomService, equipmentService]),
          createWindowResolutionContext(resourceRepo, availabilityService, TENANT_ID, 0),
        )
      ).flat();

      expect(entries.map((entry) => entry[0].resourceId)).toEqual([room.id, equipment.id]);
      expect(entries[1][0].startsAt).toEqual(new Date(CANDIDATE_START.getTime() + 30 * 60_000));
    });
  });
  describe('the service buffer on the offered window (TD51-S00)', () => {
    const TENANT_BUFFER = 25;

    async function windowEndFor(bufferAfterMinutes: number | null): Promise<Date> {
      const room = new ResourceBuilder()
        .withTenantId(TENANT_ID)
        .withType(ResourceType.ROOM)
        .withTurnoverMinutes(0)
        .build();
      await resourceRepo.save(room);
      const service = new ServiceBuilder()
        .withDurationMinutes(30)
        .withBufferAfterMinutes(bufferAfterMinutes)
        .withResourceRequirements([
          ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }),
        ])
        .build();

      const entries = (
        await resolveAvailabilityRequirementWindows(
          CANDIDATE_START,
          toPlainAvailabilityLines([service]),
          createWindowResolutionContext(
            resourceRepo,
            availabilityService,
            TENANT_ID,
            TENANT_BUFFER,
          ),
        )
      ).flat();

      return entries[0][0].endsAt;
    }

    it('extends the window by the tenant default when the service buffer is null', async () => {
      expect(await windowEndFor(null)).toEqual(
        new Date(CANDIDATE_START.getTime() + (30 + TENANT_BUFFER) * 60_000),
      );
    });

    it('extends the window by the service override, not the tenant default', async () => {
      expect(await windowEndFor(10)).toEqual(
        new Date(CANDIDATE_START.getTime() + (30 + 10) * 60_000),
      );
    });

    it('adds nothing for an explicit zero override', async () => {
      expect(await windowEndFor(0)).toEqual(new Date(CANDIDATE_START.getTime() + 30 * 60_000));
    });
  });
});
