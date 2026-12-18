import { ServiceBuilder } from '../../../../test/builders/booking/index';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { ServiceLeg } from '../../domain/service-leg';
import {
  findRequirementForAssignment,
  isInPool,
  requirementsOf,
  sharedRequirementLabel,
} from './future-commitment-alternatives.helpers';

const flat = ResourceRequirement.create({ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' });
const legRoom = ResourceRequirement.create({
  type: ResourceType.ROOM,
  selectionMode: 'AUTO_ANY',
  resourcePoolIds: ['room-1'],
});
const legStaff = ResourceRequirement.create({
  type: ResourceType.STAFF,
  selectionMode: 'AUTO_ANY',
});

// A row written before TD72: the type is all it says.
const legacy = (resourceType: ResourceType) => ({ requirementId: null, resourceType });

describe('findRequirementForAssignment', () => {
  it("returns a flat service's requirement of the assigned type", () => {
    const service = new ServiceBuilder().withResourceRequirements([flat]).build();

    expect(findRequirementForAssignment(service, null, legacy(ResourceType.ROOM))).toBe(flat);
  });

  it("returns the named leg's requirement of the assigned type", () => {
    const service = new ServiceBuilder()
      .withLegs([
        ServiceLeg.create({
          legIndex: 0,
          name: 'Prep',
          durationMinutes: 30,
          resourceRequirements: [legStaff],
        }),
        ServiceLeg.create({
          legIndex: 1,
          name: 'Sessão',
          durationMinutes: 30,
          resourceRequirements: [legRoom],
        }),
      ])
      .build();

    expect(findRequirementForAssignment(service, 1, legacy(ResourceType.ROOM))).toBe(legRoom);
    expect(findRequirementForAssignment(service, 0, legacy(ResourceType.STAFF))).toBe(legStaff);
  });

  it('returns null when the service is unknown, the leg is missing or the type is not required', () => {
    const service = new ServiceBuilder().withResourceRequirements([flat]).build();

    expect(findRequirementForAssignment(undefined, null, legacy(ResourceType.ROOM))).toBeNull();
    expect(findRequirementForAssignment(service, 3, legacy(ResourceType.ROOM))).toBeNull();
    expect(findRequirementForAssignment(service, null, legacy(ResourceType.EQUIPMENT))).toBeNull();
  });

  describe('two same-type requirements (TD72)', () => {
    const kit = ResourceRequirement.create({
      type: ResourceType.EQUIPMENT,
      selectionMode: 'AUTO_ANY',
      label: 'Kit de iluminação',
    });
    const camera = ResourceRequirement.create({
      type: ResourceType.EQUIPMENT,
      selectionMode: 'CUSTOMER_CHOICE',
      label: 'Câmera',
    });
    const service = new ServiceBuilder().withResourceRequirements([kit, camera]).build();

    it('finds each requirement by its id', () => {
      const ref = (requirementId: string) => ({
        requirementId,
        resourceType: ResourceType.EQUIPMENT,
      });

      expect(findRequirementForAssignment(service, null, ref(kit.id))).toBe(kit);
      expect(findRequirementForAssignment(service, null, ref(camera.id))).toBe(camera);
    });

    it('treats an id the service no longer holds as undeclared, never falling back to the type', () => {
      const ref = { requirementId: 'edited-away', resourceType: ResourceType.EQUIPMENT };

      expect(findRequirementForAssignment(service, null, ref)).toBeNull();
    });

    it('treats an id kept with another type as undeclared: the row recorded a different resource type', () => {
      const ref = { requirementId: kit.id, resourceType: ResourceType.STAFF };

      expect(findRequirementForAssignment(service, null, ref)).toBeNull();
    });

    it('treats a legacy row (no id) as ambiguous and returns null', () => {
      expect(
        findRequirementForAssignment(service, null, legacy(ResourceType.EQUIPMENT)),
      ).toBeNull();
    });

    it('never reads the flat list for a leg lookup', () => {
      const legged = new ServiceBuilder()
        .withResourceRequirements([kit])
        .withLegs([
          ServiceLeg.create({
            legIndex: 0,
            name: 'Sessão',
            durationMinutes: 30,
            resourceRequirements: [camera],
          }),
        ])
        .build();
      const ref = { requirementId: kit.id, resourceType: ResourceType.EQUIPMENT };

      expect(findRequirementForAssignment(legged, 0, ref)).toBeNull();
      expect(requirementsOf(legged, 0)).toEqual([camera]);
    });

    it('shares a label only when every row filled the same requirement', () => {
      expect(sharedRequirementLabel([kit, kit])).toBe('Kit de iluminação');
      expect(sharedRequirementLabel([kit, camera])).toBeNull();
      expect(sharedRequirementLabel([kit, null])).toBeNull();
      expect(sharedRequirementLabel([])).toBeNull();
    });
  });
});

describe('isInPool', () => {
  it.each([
    [null, true],
    [[], true],
    [['a', 'b'], true],
  ])('treats %j as containing "a"', (pool, expected) => {
    expect(isInPool(pool as string[] | null, 'a')).toBe(expected);
  });

  it('excludes a resource outside a non-empty pool', () => {
    expect(isInPool(['a', 'b'], 'c')).toBe(false);
  });
});
