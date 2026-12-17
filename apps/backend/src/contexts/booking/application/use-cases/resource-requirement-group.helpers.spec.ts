import { ResourceBuilder } from '../../../../test/builders/booking/index';
import { InMemoryResourceOccupancyRepository } from '../../../../test/repositories/booking/in-memory-resource-occupancy.repository';
import { InMemoryResourceRepository } from '../../../../test/repositories/booking/in-memory-resource.repository';
import { BookingServiceResourceTypeUnavailableError } from '../../domain/errors/booking-domain.error';
import { Resource } from '../../domain/resource.aggregate';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { AvailabilityService } from '../../domain/services/availability.service';
import { resolveRequirementGroup } from './resource-requirement-group.helpers';
import { ResolutionContext } from './resource-resolution-context.helpers';

const TENANT = '10000000-0000-4000-8000-0000000072a1';
const START = new Date('2030-01-07T12:00:00.000Z');
const END = new Date('2030-01-07T13:00:00.000Z');
const WINDOW = { windowStart: START, windowEnd: END, effectiveGapMinutes: () => 0 };

// TD72 — several requirements of one type in one overlap group (one flat line, or one leg).
describe('resolveRequirementGroup()', () => {
  let resourceRepo: InMemoryResourceRepository;
  let occupancyRepo: InMemoryResourceOccupancyRepository;

  const seedEquipment = async (name: string): Promise<Resource> => {
    const resource = new ResourceBuilder()
      .withTenantId(TENANT)
      .withType(ResourceType.EQUIPMENT)
      .withName(name)
      .build();
    await resourceRepo.save(resource);
    return resource;
  };

  const requirement = (
    label: string,
    selectionMode: 'AUTO_ANY' | 'CUSTOMER_CHOICE' | 'NONE',
    pool: Resource[] | null = null,
  ) =>
    ResourceRequirement.create({
      type: ResourceType.EQUIPMENT,
      selectionMode,
      label,
      resourcePoolIds: pool ? pool.map((resource) => resource.id) : null,
    });

  const context = (): ResolutionContext => ({
    resourceRepo,
    availabilityService: new AvailabilityService(),
    occupancyRepo,
    tenantId: TENANT,
    timezone: 'America/Sao_Paulo',
    resourceCache: new Map(),
    activeResourcesByType: new Map(),
    excludeBookingLineIds: [],
  });

  const names = (groups: Resource[][]) => groups.map((group) => group.map((r) => r.name));

  beforeEach(() => {
    resourceRepo = new InMemoryResourceRepository();
    occupancyRepo = new InMemoryResourceOccupancyRepository();
  });

  it('gives two same-type requirements over one pool two different resources', async () => {
    await seedEquipment('Camera');
    await seedEquipment('Lighting kit');
    const lighting = requirement('Lighting', 'AUTO_ANY');
    const camera = requirement('Camera', 'AUTO_ANY');

    const result = await resolveRequirementGroup(
      [
        { requirement: lighting, chosenResourceIds: [] },
        { requirement: camera, chosenResourceIds: [] },
      ],
      context(),
      WINDOW,
    );

    const [first, second] = result.map((group) => group[0].id);
    expect(first).not.toBe(second);
  });

  it('re-routes the earlier requirement when the later one has only that resource', async () => {
    const shared = await seedEquipment('Shared');
    const other = await seedEquipment('Other');
    const flexible = requirement('Flexible', 'AUTO_ANY');
    const narrow = requirement('Narrow', 'AUTO_ANY', [shared]);

    const result = await resolveRequirementGroup(
      [
        { requirement: flexible, chosenResourceIds: [] },
        { requirement: narrow, chosenResourceIds: [] },
      ],
      context(),
      WINDOW,
    );

    expect(result.map((group) => group[0].id)).toEqual([other.id, shared.id]);
  });

  it('keeps a customer pick fixed and gives the other requirement a different resource', async () => {
    const picked = await seedEquipment('Picked');
    await seedEquipment('Spare');
    const choice = requirement('Chosen', 'CUSTOMER_CHOICE');
    const auto = requirement('Automatic', 'AUTO_ANY');

    const result = await resolveRequirementGroup(
      [
        { requirement: auto, chosenResourceIds: [] },
        { requirement: choice, chosenResourceIds: [picked.id] },
      ],
      context(),
      WINDOW,
    );

    expect(names(result)).toEqual([['Spare'], ['Picked']]);
  });

  it('keeps a NONE requirement on its first eligible resource and refuses a group that would need it moved', async () => {
    const first = await seedEquipment('First');
    await seedEquipment('Second');
    const fixed = requirement('Fixed', 'NONE', [first]);
    const unrestricted = requirement('Unrestricted', 'NONE');
    const narrow = requirement('Narrow', 'AUTO_ANY', [first]);

    // The unrestricted NONE would take its first eligible resource, the one the narrow requirement
    // needs: the matching must not move it to the other resource to make the group fit.
    await expect(
      resolveRequirementGroup(
        [
          { requirement: unrestricted, chosenResourceIds: [] },
          { requirement: narrow, chosenResourceIds: [] },
        ],
        context(),
        WINDOW,
      ),
    ).rejects.toBeInstanceOf(BookingServiceResourceTypeUnavailableError);

    const kept = await resolveRequirementGroup(
      [
        { requirement: fixed, chosenResourceIds: [] },
        { requirement: requirement('Other', 'AUTO_ANY', null), chosenResourceIds: [] },
      ],
      context(),
      WINDOW,
    );
    expect(names(kept)).toEqual([['First'], ['Second']]);
  });

  it('leaves requirements of disjoint pools exactly as each would resolve alone', async () => {
    const a = await seedEquipment('A');
    const b = await seedEquipment('B');

    const result = await resolveRequirementGroup(
      [
        { requirement: requirement('One', 'AUTO_ANY', [a]), chosenResourceIds: [] },
        { requirement: requirement('Two', 'AUTO_ANY', [b]), chosenResourceIds: [] },
      ],
      context(),
      WINDOW,
    );

    expect(names(result)).toEqual([['A'], ['B']]);
  });

  it('skips a busy resource when a free one can serve the group', async () => {
    const busy = await seedEquipment('Busy');
    await seedEquipment('Free one');
    await seedEquipment('Free two');
    occupancyRepo.seed(TENANT, 'other-line', {
      resourceId: busy.id,
      startsAt: START,
      endsAt: END,
      resourceType: ResourceType.EQUIPMENT,
      resourceName: busy.name,
      requirementId: null,
      legIndex: null,
      quantityPosition: null,
      gapMinutes: null,
      gapSource: null,
      selectionMode: 'AUTO_ANY',
      isBundleMember: false,
    });

    const result = await resolveRequirementGroup(
      [
        { requirement: requirement('One', 'AUTO_ANY'), chosenResourceIds: [] },
        { requirement: requirement('Two', 'AUTO_ANY'), chosenResourceIds: [] },
      ],
      context(),
      WINDOW,
    );

    expect(names(result).flat().sort()).toEqual(['Free one', 'Free two']);
  });

  it('names the requirement by its label when the type has fewer resources than requirements', async () => {
    await seedEquipment('Only one');
    const lighting = requirement('Lighting', 'AUTO_ANY');
    const camera = requirement('Camera', 'AUTO_ANY');

    const attempt = resolveRequirementGroup(
      [
        { requirement: lighting, chosenResourceIds: [] },
        { requirement: camera, chosenResourceIds: [] },
      ],
      context(),
      WINDOW,
    );

    await expect(attempt).rejects.toBeInstanceOf(BookingServiceResourceTypeUnavailableError);
    await expect(attempt).rejects.toThrow('"Camera"');
  });

  it('falls back to the busy resources so the slot check names the conflict, not "unavailable"', async () => {
    const only = await seedEquipment('Only');
    await seedEquipment('Second');
    for (const resource of [only]) {
      occupancyRepo.seed(TENANT, `line-${resource.id}`, {
        resourceId: resource.id,
        startsAt: START,
        endsAt: END,
        resourceType: ResourceType.EQUIPMENT,
        resourceName: resource.name,
        requirementId: null,
        legIndex: null,
        quantityPosition: null,
        gapMinutes: null,
        gapSource: null,
        selectionMode: 'AUTO_ANY',
        isBundleMember: false,
      });
    }

    // Two requirements, two resources, but one of them is busy: structurally feasible, so the
    // group still resolves and assertSlotFree (the caller) raises the 409.
    const result = await resolveRequirementGroup(
      [
        { requirement: requirement('One', 'AUTO_ANY'), chosenResourceIds: [] },
        { requirement: requirement('Two', 'AUTO_ANY'), chosenResourceIds: [] },
      ],
      context(),
      WINDOW,
    );

    expect(names(result).flat().sort()).toEqual(['Only', 'Second']);
  });
});
