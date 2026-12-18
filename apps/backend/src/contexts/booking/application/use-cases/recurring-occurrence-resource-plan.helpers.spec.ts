import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { ResourceBuilder } from '../../../../test/builders/booking/index';
import { ResourceType } from '../../domain/resource.types';
import { Resource } from '../../domain/resource.aggregate';
import { ResourceOccupancyWindow } from '../ports/resource-occupancy-repository.port';
import {
  planBundleOccurrences,
  planOccurrenceResources,
} from './recurring-occurrence-resource-plan.helpers';

const TENANT = '10000000-0000-4000-8000-000000000600';
const TIMEZONE = 'America/Sao_Paulo';

// Tuesdays at 13:00 UTC (10:00 São Paulo), three weeks running.
const OCCURRENCES = [1, 8, 15].map((day) => ({
  occurrenceStart: new Date(Date.UTC(2026, 9, day, 13)),
  occurrenceStartLocalDate: `2026-10-${String(day).padStart(2, '0')}`,
}));

describe('planOccurrenceResources', () => {
  let occupancyRepo: InMemoryResourceOccupancyRepository;
  let resources: Resource[];

  const resource = (name: string) =>
    new ResourceBuilder().withTenantId(TENANT).withType(ResourceType.ROOM).withName(name).build();

  // The resource with the smaller id sorts first on a tie — order them so "a" < "b" < "c".
  function orderedResources(count: number): Resource[] {
    return Array.from({ length: count }, (_, i) => resource(`Sala ${i}`)).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
  }

  function occupy(resourceId: string, startsAt: Date, hours = 1): void {
    occupancyRepo.seed(TENANT, `line-${Math.random()}`, {
      resourceId,
      resourceType: ResourceType.ROOM,
      resourceName: 'Sala',
      requirementId: null,
      legIndex: null,
      quantityPosition: null,
      selectionMode: 'AUTO_ANY',
      isBundleMember: false,
      gapMinutes: null,
      gapSource: null,
      startsAt,
      endsAt: new Date(startsAt.getTime() + hours * 3_600_000),
    });
  }

  const busyWindow = (resourceId: string, startsAt: Date): ResourceOccupancyWindow => ({
    resourceId,
    startsAt,
    endsAt: new Date(startsAt.getTime() + 3_600_000),
  });

  function plan(
    selectionMode: 'CUSTOMER_CHOICE' | 'AUTO_ANY' | 'AUTO_FUNGIBLE_POOL' | 'NONE',
    unavailableWindows: ResourceOccupancyWindow[] = [],
  ) {
    return planOccurrenceResources(occupancyRepo, {
      tenantId: TENANT,
      timezone: TIMEZONE,
      selectionMode,
      resources,
      occurrences: OCCURRENCES,
      unavailableWindows,
    });
  }

  beforeEach(() => {
    occupancyRepo = new InMemoryResourceOccupancyRepository();
  });

  it('assigns the chosen resource to every occurrence for CUSTOMER_CHOICE, without any query', async () => {
    resources = orderedResources(1);
    const windowsSpy = jest.spyOn(occupancyRepo, 'findActiveWindows');

    const result = await plan('CUSTOMER_CHOICE');

    expect(result.map((r) => r.id)).toEqual(Array(3).fill(resources[0].id));
    expect(windowsSpy).not.toHaveBeenCalled();
  });

  // TD49-S03: a default-shape service has one LOCATION and mode NONE. With more than one the plan
  // would treat NONE like AUTO_ANY, which differs from a one-off booking's first-eligible pick; a
  // tenant has exactly one active LOCATION (multi-location is out of scope), so only one is pinned.
  it('assigns the single LOCATION to every occurrence for NONE, without loading the day load', async () => {
    resources = orderedResources(1);
    const windowsSpy = jest.spyOn(occupancyRepo, 'findActiveWindows');

    const result = await plan('NONE');

    expect(result.map((r) => r.id)).toEqual(Array(3).fill(resources[0].id));
    expect(windowsSpy).not.toHaveBeenCalled();
  });

  describe('AUTO_FUNGIBLE_POOL', () => {
    beforeEach(() => {
      resources = orderedResources(3);
    });

    it('assigns the lowest resource id to every occurrence when all are free', async () => {
      const result = await plan('AUTO_FUNGIBLE_POOL');

      expect(result.map((r) => r.id)).toEqual(Array(3).fill(resources[0].id));
    });

    it('takes the first unit by id that is free at each occurrence', async () => {
      const unavailable = [
        busyWindow(resources[0].id, OCCURRENCES[0].occurrenceStart),
        busyWindow(resources[0].id, OCCURRENCES[1].occurrenceStart),
        busyWindow(resources[1].id, OCCURRENCES[1].occurrenceStart),
      ];

      const result = await plan('AUTO_FUNGIBLE_POOL', unavailable);

      expect(result.map((r) => r.id)).toEqual([resources[1].id, resources[2].id, resources[0].id]);
    });

    it('ignores the day load, so a busier lower id still wins', async () => {
      occupy(resources[0].id, new Date(Date.UTC(2026, 9, 1, 17)));
      const windowsSpy = jest.spyOn(occupancyRepo, 'findActiveWindows');

      const result = await plan('AUTO_FUNGIBLE_POOL');

      expect(result[0].id).toBe(resources[0].id);
      expect(windowsSpy).not.toHaveBeenCalled();
    });

    it('falls back to the lowest id when every unit looks unavailable', async () => {
      const unavailable = resources.map((r) => busyWindow(r.id, OCCURRENCES[0].occurrenceStart));

      const result = await plan('AUTO_FUNGIBLE_POOL', unavailable);

      expect(result[0].id).toBe(resources[0].id);
    });

    it('does not depend on the order the resources were loaded in', async () => {
      const lowest = resources[0];
      resources = [...resources].reverse();

      const result = await plan('AUTO_FUNGIBLE_POOL');

      expect(result.map((r) => r.id)).toEqual(Array(3).fill(lowest.id));
    });
  });

  it('plans AUTO_ANY with a single eligible resource without querying the load', async () => {
    resources = orderedResources(1);
    const windowsSpy = jest.spyOn(occupancyRepo, 'findActiveWindows');

    const result = await plan('AUTO_ANY');

    expect(result).toHaveLength(3);
    expect(windowsSpy).not.toHaveBeenCalled();
  });

  describe('AUTO_ANY', () => {
    beforeEach(() => {
      resources = orderedResources(3);
    });

    it('breaks a tie on load by resource id', async () => {
      const result = await plan('AUTO_ANY');

      expect(result.map((r) => r.id)).toEqual(Array(3).fill(resources[0].id));
    });

    it('prefers the resource with the least load on the occurrence own day', async () => {
      // On the first occurrence day, resources[0] and resources[1] already have bookings.
      occupy(resources[0].id, new Date(Date.UTC(2026, 9, 1, 17)));
      occupy(resources[1].id, new Date(Date.UTC(2026, 9, 1, 15)));
      occupy(resources[1].id, new Date(Date.UTC(2026, 9, 1, 18)));

      const result = await plan('AUTO_ANY');

      expect(result[0].id).toBe(resources[2].id);
      expect(result[1].id).toBe(resources[0].id);
      expect(result[2].id).toBe(resources[0].id);
    });

    it('never picks a resource that is busy at the occurrence window', async () => {
      const busy = [busyWindow(resources[0].id, OCCURRENCES[1].occurrenceStart)];

      const result = await plan('AUTO_ANY', busy);

      expect(result[0].id).toBe(resources[0].id);
      expect(result[1].id).toBe(resources[1].id);
      expect(result[2].id).toBe(resources[0].id);
    });

    it('counts a load on another day as no load', async () => {
      occupy(resources[0].id, new Date(Date.UTC(2026, 9, 4, 15)));

      const result = await plan('AUTO_ANY');

      expect(result[0].id).toBe(resources[0].id);
    });

    it('does not count a REQUESTED row or another tenant as load', async () => {
      occupancyRepo.seed('other-tenant', 'line-x', {
        resourceId: resources[0].id,
        resourceType: ResourceType.ROOM,
        resourceName: 'Sala',
        requirementId: null,
        legIndex: null,
        quantityPosition: null,
        selectionMode: 'AUTO_ANY',
        isBundleMember: false,
        gapMinutes: null,
        gapSource: null,
        startsAt: new Date(Date.UTC(2026, 9, 1, 15)),
        endsAt: new Date(Date.UTC(2026, 9, 1, 16)),
      });

      const result = await plan('AUTO_ANY');

      expect(result[0].id).toBe(resources[0].id);
    });

    it('falls back to every resource when all look busy, leaving the insert to report it', async () => {
      const busy = resources.map((r) => busyWindow(r.id, OCCURRENCES[0].occurrenceStart));

      const result = await plan('AUTO_ANY', busy);

      expect(result[0].id).toBe(resources[0].id);
    });

    it('loads the day windows of the whole term with a single query', async () => {
      const windowsSpy = jest.spyOn(occupancyRepo, 'findActiveWindows');

      await plan('AUTO_ANY');

      expect(windowsSpy).toHaveBeenCalledTimes(1);
    });
  });
});

describe('planBundleOccurrences', () => {
  let occupancyRepo: InMemoryResourceOccupancyRepository;

  const make = (type: ResourceType, name: string) =>
    new ResourceBuilder()
      .withTenantId(TENANT)
      .withType(type)
      .withRefId(type === ResourceType.STAFF ? name + '-ref' : null)
      .withName(name)
      .build();

  function planFull(
    requirements: {
      selectionMode: 'CUSTOMER_CHOICE' | 'AUTO_ANY' | 'AUTO_FUNGIBLE_POOL' | 'NONE';
      resources: Resource[];
    }[],
    unavailableWindows: ResourceOccupancyWindow[] = [],
  ) {
    return planBundleOccurrences(occupancyRepo, {
      tenantId: TENANT,
      timezone: TIMEZONE,
      occurrences: OCCURRENCES,
      unavailableWindows,
      requirements,
    });
  }

  async function plan(
    requirements: Parameters<typeof planFull>[0],
    unavailableWindows: ResourceOccupancyWindow[] = [],
  ) {
    return (await planFull(requirements, unavailableWindows)).assignments;
  }

  beforeEach(() => {
    occupancyRepo = new InMemoryResourceOccupancyRepository();
  });

  it('returns, per occurrence, one resource per requirement in the requirement order', async () => {
    const staff = make(ResourceType.STAFF, 'Ana');
    const room = make(ResourceType.ROOM, 'Sala A');

    const result = await plan([
      { selectionMode: 'CUSTOMER_CHOICE', resources: [staff] },
      { selectionMode: 'AUTO_ANY', resources: [room] },
    ]);

    expect(result.map((resources) => resources.map((r) => r.id))).toEqual(
      OCCURRENCES.map(() => [staff.id, room.id]),
    );
  });

  it('never picks, for an automatic requirement, a resource busy in that occurrence', async () => {
    const staff = make(ResourceType.STAFF, 'Ana');
    const rooms = [make(ResourceType.ROOM, 'Sala A'), make(ResourceType.ROOM, 'Sala B')].sort(
      (a, b) => a.id.localeCompare(b.id),
    );
    const busy: ResourceOccupancyWindow = {
      resourceId: rooms[0].id,
      startsAt: OCCURRENCES[1].occurrenceStart,
      endsAt: new Date(OCCURRENCES[1].occurrenceStart.getTime() + 3_600_000),
    };

    const result = await plan(
      [
        { selectionMode: 'CUSTOMER_CHOICE', resources: [staff] },
        { selectionMode: 'AUTO_ANY', resources: rooms },
      ],
      [busy],
    );

    expect(result[1][1].id).toBe(rooms[1].id);
    expect(result[0][1].id).toBe(rooms[0].id);
  });

  it('gives two requirements of one type different resources in the same occurrence', async () => {
    const rooms = [make(ResourceType.ROOM, 'Sala A'), make(ResourceType.ROOM, 'Sala B')];

    const result = await plan([
      { selectionMode: 'AUTO_ANY', resources: rooms },
      { selectionMode: 'AUTO_ANY', resources: rooms },
    ]);

    for (const [first, second] of result) expect(first.id).not.toBe(second.id);
  });

  it('plans a customer-chosen resource before an automatic requirement that could also use it', async () => {
    const [a, b] = [make(ResourceType.ROOM, 'Sala A'), make(ResourceType.ROOM, 'Sala B')].sort(
      (x, y) => x.id.localeCompare(y.id),
    );

    const result = await plan([
      { selectionMode: 'AUTO_ANY', resources: [a, b] },
      { selectionMode: 'CUSTOMER_CHOICE', resources: [a] },
    ]);

    expect(result.map(([auto, chosen]) => [auto.id, chosen.id])).toEqual(
      OCCURRENCES.map(() => [b.id, a.id]),
    );
  });

  it('reports every occurrence as a conflict when the requirements share too few resources', async () => {
    const sala = make(ResourceType.ROOM, 'Sala A');

    const result = await planFull([
      { selectionMode: 'AUTO_ANY', resources: [sala] },
      { selectionMode: 'AUTO_FUNGIBLE_POOL', resources: [sala] },
    ]);

    expect(result.conflicts).toEqual(
      OCCURRENCES.map((o) => ({ occurrenceStart: o.occurrenceStart, reason: 'OCCUPIED' })),
    );
  });

  it('plans a NONE requirement on its single resource', async () => {
    const location = make(ResourceType.LOCATION, 'Unidade');
    const staff = make(ResourceType.STAFF, 'Ana');

    const result = await plan([
      { selectionMode: 'NONE', resources: [location] },
      { selectionMode: 'CUSTOMER_CHOICE', resources: [staff] },
    ]);

    expect(result.every(([first]) => first.id === location.id)).toBe(true);
  });

  it('plans nothing for a term without occurrences', async () => {
    const result = await planBundleOccurrences(occupancyRepo, {
      tenantId: TENANT,
      timezone: TIMEZONE,
      occurrences: [],
      unavailableWindows: [],
      requirements: [{ selectionMode: 'AUTO_ANY', resources: [make(ResourceType.ROOM, 'Sala A')] }],
    });

    expect(result).toEqual({ assignments: [], conflicts: [] });
  });

  describe('requirements that share resources are assigned exactly', () => {
    // Ids ascend A < B < C, the order every tie is broken in.
    const [a, b, c] = ['A', 'B', 'C']
      .map((name) => make(ResourceType.EQUIPMENT, `Equipamento ${name}`))
      .sort((x, y) => x.id.localeCompare(y.id));
    const auto = (resources: Resource[]) => ({ selectionMode: 'AUTO_ANY' as const, resources });

    it('finds the assignment a greedy plan misses: the first requirement gives way to the others', async () => {
      // Greedy hands A to the first requirement, C to the second and leaves the third nothing;
      // B for the first, A and C for the others is valid.
      const result = await planFull([auto([a, b]), auto([a, c]), auto([a, c])]);

      expect(result.conflicts).toEqual([]);
      for (const [first, second, third] of result.assignments) {
        expect(first.id).toBe(b.id);
        expect(new Set([second.id, third.id])).toEqual(new Set([a.id, c.id]));
      }
    });

    it('keeps every requirement on its preferred resource when nothing is contested', async () => {
      const result = await plan([auto([a, b, c]), auto([a, b, c])]);

      expect(result.map(([first, second]) => [first.id, second.id])).toEqual(
        OCCURRENCES.map(() => [a.id, b.id]),
      );
    });

    it('refuses only the occurrences no assignment can serve', async () => {
      const busy = (resource: Resource, occurrence: number): ResourceOccupancyWindow => ({
        resourceId: resource.id,
        startsAt: OCCURRENCES[occurrence].occurrenceStart,
        endsAt: new Date(OCCURRENCES[occurrence].occurrenceStart.getTime() + 3_600_000),
      });

      const result = await planFull([auto([a, b]), auto([a, b])], [busy(a, 1), busy(a, 2)]);

      expect(result.conflicts).toEqual([
        { occurrenceStart: OCCURRENCES[1].occurrenceStart, reason: 'OCCUPIED' },
        { occurrenceStart: OCCURRENCES[2].occurrenceStart, reason: 'OCCUPIED' },
      ]);
      expect(result.assignments[0].map((r) => r.id)).toEqual([a.id, b.id]);
    });

    it('refuses an occurrence in which a customer’s pick is unavailable', async () => {
      const result = await planFull(
        [{ selectionMode: 'CUSTOMER_CHOICE', resources: [a] }, auto([a, b])],
        [
          {
            resourceId: a.id,
            startsAt: OCCURRENCES[0].occurrenceStart,
            endsAt: new Date(OCCURRENCES[0].occurrenceStart.getTime() + 3_600_000),
          },
        ],
      );

      expect(result.conflicts).toEqual([
        { occurrenceStart: OCCURRENCES[0].occurrenceStart, reason: 'OCCUPIED' },
      ]);
    });

    it('plans requirements that share nothing on their own, as before', async () => {
      const result = await planFull([auto([a]), auto([b])]);

      expect(result.conflicts).toEqual([]);
      expect(result.assignments.map(([first, second]) => [first.id, second.id])).toEqual(
        OCCURRENCES.map(() => [a.id, b.id]),
      );
    });
  });
});
