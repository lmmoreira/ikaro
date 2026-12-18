import { ClassResourceSlot } from './class-resource-slot';
import {
  BookingServiceResourceTypeUnavailableError,
  ClassResourceSlotDuplicateTypeError,
  ClassResourceSlotResourceNotActiveError,
  ResourceRequirementInvalidError,
  ResourceRequirementSetInvalidError,
} from './errors/booking-domain.error';
import { BookingErrorCode } from '@ikaro/types';
import { ResourceRequirement } from './resource-requirement';
import {
  assertClassResourceSlotsAvailable,
  assertResourceRequirementsAvailable,
} from './resource-requirement-availability';
import { ResourceType } from './resource.types';

function requirement(
  type: ResourceType,
  resourcePoolIds: string[] | null = null,
  requiredQuantity = 1,
): ResourceRequirement {
  return ResourceRequirement.create({
    type,
    selectionMode: 'CUSTOMER_CHOICE',
    resourcePoolIds,
    requiredQuantity,
  });
}

describe('assertResourceRequirementsAvailable()', () => {
  it('passes when every requirement type has at least one active resource', () => {
    expect(() =>
      assertResourceRequirementsAvailable(
        [requirement(ResourceType.STAFF)],
        new Map([[ResourceType.STAFF, new Set(['r-1'])]]),
      ),
    ).not.toThrow();
  });

  it('throws BookingServiceResourceTypeUnavailableError when a type has no active resources', () => {
    expect(() =>
      assertResourceRequirementsAvailable([requirement(ResourceType.STAFF)], new Map()),
    ).toThrow(BookingServiceResourceTypeUnavailableError);
  });

  it('throws BookingServiceResourceTypeUnavailableError when a type maps to an empty set', () => {
    expect(() =>
      assertResourceRequirementsAvailable(
        [requirement(ResourceType.STAFF)],
        new Map([[ResourceType.STAFF, new Set<string>()]]),
      ),
    ).toThrow(BookingServiceResourceTypeUnavailableError);
  });

  it('throws ResourceRequirementInvalidError when a resourcePoolIds entry is not an active resource', () => {
    expect(() =>
      assertResourceRequirementsAvailable(
        [requirement(ResourceType.STAFF, ['not-active'])],
        new Map([[ResourceType.STAFF, new Set(['r-1'])]]),
      ),
    ).toThrow(ResourceRequirementInvalidError);
  });

  it('passes when every resourcePoolIds entry is an active resource of the matching type', () => {
    expect(() =>
      assertResourceRequirementsAvailable(
        [requirement(ResourceType.STAFF, ['r-1', 'r-2'])],
        new Map([[ResourceType.STAFF, new Set(['r-1', 'r-2', 'r-3'])]]),
      ),
    ).not.toThrow();
  });

  describe('requiredQuantity vs. candidate count', () => {
    const active = new Map([[ResourceType.STAFF, new Set(['r-1', 'r-2', 'r-3'])]]);

    it.each([
      ['an explicit pool smaller than the quantity', ['r-1'], 2],
      ['a duplicated explicit pool entry counted once', ['r-1', 'r-1'], 2],
      ['no pool and fewer active resources than the quantity', null, 4],
      ['an empty pool (unset) and fewer active resources than the quantity', [], 4],
    ])('rejects %s', (_label, pool, quantity) => {
      expect(() =>
        assertResourceRequirementsAvailable(
          [requirement(ResourceType.STAFF, pool, quantity)],
          active,
        ),
      ).toThrow(ResourceRequirementInvalidError);
    });

    it.each([
      ['an explicit pool exactly the quantity', ['r-1', 'r-2'], 2],
      ['an explicit pool larger than the quantity', ['r-1', 'r-2', 'r-3'], 2],
      ['no pool and as many active resources as the quantity', null, 3],
    ])('accepts %s', (_label, pool, quantity) => {
      expect(() =>
        assertResourceRequirementsAvailable(
          [requirement(ResourceType.STAFF, pool, quantity)],
          active,
        ),
      ).not.toThrow();
    });

    it('reports the failure on the requiredQuantity field', () => {
      expect.assertions(1);
      try {
        assertResourceRequirementsAvailable([requirement(ResourceType.STAFF, ['r-1'], 2)], active);
      } catch (error) {
        expect(error).toMatchObject({ field: 'requiredQuantity' });
      }
    });
  });
});

describe('assertClassResourceSlotsAvailable()', () => {
  it('passes when every slot type has at least one active resource and every eligibleResourceIds entry is active', () => {
    expect(() =>
      assertClassResourceSlotsAvailable(
        [ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['r-1'] })],
        new Map([[ResourceType.ROOM, new Set(['r-1', 'r-2'])]]),
      ),
    ).not.toThrow();
  });

  it('throws ClassResourceSlotDuplicateTypeError for a duplicate type across slots', () => {
    expect(() =>
      assertClassResourceSlotsAvailable(
        [
          ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['r-1'] }),
          ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['r-2'] }),
        ],
        new Map([[ResourceType.ROOM, new Set(['r-1', 'r-2'])]]),
      ),
    ).toThrow(ClassResourceSlotDuplicateTypeError);
  });

  it('throws BookingServiceResourceTypeUnavailableError when a slot type has no active resources', () => {
    expect(() =>
      assertClassResourceSlotsAvailable(
        [ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['r-1'] })],
        new Map(),
      ),
    ).toThrow(BookingServiceResourceTypeUnavailableError);
  });

  it('throws ClassResourceSlotResourceNotActiveError when an eligibleResourceIds entry is not active', () => {
    expect(() =>
      assertClassResourceSlotsAvailable(
        [
          ClassResourceSlot.create({
            type: ResourceType.ROOM,
            eligibleResourceIds: ['not-active'],
          }),
        ],
        new Map([[ResourceType.ROOM, new Set(['r-1'])]]),
      ),
    ).toThrow(ClassResourceSlotResourceNotActiveError);
  });
});

describe('assertResourceRequirementsAvailable() — several requirements of one type (TD72)', () => {
  const equipmentIds = ['e-1', 'e-2', 'e-3', 'e-4', 'e-5', 'e-6'];
  const active = new Map([
    [ResourceType.EQUIPMENT, new Set(equipmentIds)],
    [ResourceType.LOCATION, new Set(['l-1', 'l-2'])],
    [ResourceType.STAFF, new Set(['s-1'])],
  ]);

  function labelled(
    type: ResourceType,
    label: string | null,
    pool: string[] | null = null,
    quantity = 1,
  ): ResourceRequirement {
    return ResourceRequirement.create({
      type,
      label,
      selectionMode: 'CUSTOMER_CHOICE',
      resourcePoolIds: pool,
      requiredQuantity: quantity,
    });
  }

  function rejection(
    requirements: ResourceRequirement[],
    fieldPrefix?: string,
  ): ResourceRequirementSetInvalidError {
    try {
      assertResourceRequirementsAvailable(requirements, active, fieldPrefix);
    } catch (error) {
      if (error instanceof ResourceRequirementSetInvalidError) return error;
      throw error;
    }
    throw new Error('expected the requirements to be rejected');
  }

  it('accepts two EQUIPMENT requirements with distinct labels', () => {
    expect(() =>
      assertResourceRequirementsAvailable(
        [
          labelled(ResourceType.EQUIPMENT, 'Lighting kit', ['e-1']),
          labelled(ResourceType.EQUIPMENT, 'Camera', ['e-2']),
        ],
        active,
        'legs.1.resourceRequirements',
      ),
    ).not.toThrow();
  });

  it('treats a blank label as no label for a repeated type', () => {
    const error = rejection([
      labelled(ResourceType.EQUIPMENT, 'Camera'),
      labelled(ResourceType.EQUIPMENT, '   '),
    ]);
    expect(error.code).toBe(BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED);
  });

  it('accepts a lone requirement without a label (existing services stay valid)', () => {
    expect(() =>
      assertResourceRequirementsAvailable(
        [labelled(ResourceType.EQUIPMENT, null), labelled(ResourceType.STAFF, null)],
        active,
      ),
    ).not.toThrow();
  });

  it('rejects a repeated type with a missing label and names the row', () => {
    const error = rejection([
      labelled(ResourceType.EQUIPMENT, 'Camera'),
      labelled(ResourceType.EQUIPMENT, null),
    ]);
    expect(error.code).toBe(BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED);
    expect(error.field).toBe('resourceRequirements.1.label');
  });

  it('rejects the same label ignoring case and surrounding spaces, but not across types', () => {
    const error = rejection(
      [labelled(ResourceType.EQUIPMENT, 'Camera'), labelled(ResourceType.EQUIPMENT, '  CAMERA ')],
      'legs.2.resourceRequirements',
    );
    expect(error.code).toBe(BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LABEL_DUPLICATE);
    expect(error.field).toBe('legs.2.resourceRequirements.1.label');
    expect(() =>
      assertResourceRequirementsAvailable(
        [labelled(ResourceType.EQUIPMENT, 'Main'), labelled(ResourceType.STAFF, 'Main')],
        active,
      ),
    ).not.toThrow();
  });

  it('accepts 4 requirements of a type and rejects the 5th', () => {
    const four = ['a', 'b', 'c', 'd'].map((label) => labelled(ResourceType.EQUIPMENT, label));
    expect(() => assertResourceRequirementsAvailable(four, active)).not.toThrow();
    const error = rejection([...four, labelled(ResourceType.EQUIPMENT, 'e')]);
    expect(error.code).toBe(BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_TYPE_LIMIT_EXCEEDED);
    expect(error.field).toBe('resourceRequirements.4.type');
  });

  it('accepts requiredQuantity adding up to 8 and rejects 9', () => {
    const eight = [
      labelled(ResourceType.EQUIPMENT, null, null, 6),
      labelled(ResourceType.LOCATION, null, null, 2),
    ];
    expect(() => assertResourceRequirementsAvailable(eight, active)).not.toThrow();
    const error = rejection([
      labelled(ResourceType.EQUIPMENT, 'a', null, 6),
      labelled(ResourceType.EQUIPMENT, 'b', null, 3),
    ]);
    expect(error.code).toBe(BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_UNIT_LIMIT_EXCEEDED);
    expect(error.field).toBe('resourceRequirements.1.requiredQuantity');
  });

  it('rejects a second LOCATION requirement and accepts one', () => {
    expect(() =>
      assertResourceRequirementsAvailable([labelled(ResourceType.LOCATION, null)], active),
    ).not.toThrow();
    const error = rejection([
      labelled(ResourceType.LOCATION, 'A'),
      labelled(ResourceType.LOCATION, 'B'),
    ]);
    expect(error.code).toBe(BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_LOCATION_NOT_REPEATABLE);
    expect(error.field).toBe('resourceRequirements.1.type');
  });

  it('rejects two quantity-1 requirements over a single resource and accepts two', () => {
    const tooFew = new Map([[ResourceType.EQUIPMENT, new Set(['e-1'])]]);
    const two = [
      labelled(ResourceType.EQUIPMENT, 'Kit'),
      labelled(ResourceType.EQUIPMENT, 'Camera'),
    ];
    expect(() => assertResourceRequirementsAvailable(two, tooFew)).toThrow(
      ResourceRequirementSetInvalidError,
    );
    expect(() =>
      assertResourceRequirementsAvailable(
        two,
        new Map([[ResourceType.EQUIPMENT, new Set(['e-1', 'e-2'])]]),
      ),
    ).not.toThrow();
  });

  it('rejects {r1}, {r1}, {r2, r3}: as many candidates as units, still unfillable', () => {
    const error = rejection([
      labelled(ResourceType.EQUIPMENT, 'a', ['e-1']),
      labelled(ResourceType.EQUIPMENT, 'b', ['e-1']),
      labelled(ResourceType.EQUIPMENT, 'c', ['e-2', 'e-3']),
    ]);
    expect(error.code).toBe(
      BookingErrorCode.SERVICE_RESOURCE_REQUIREMENT_COMBINED_DEMAND_UNSATISFIABLE,
    );
    expect(error.field).toBe('resourceRequirements.1.requiredQuantity');
  });

  it('accepts overlapping pools that are fillable only by moving a unit', () => {
    expect(() =>
      assertResourceRequirementsAvailable(
        [
          labelled(ResourceType.EQUIPMENT, 'a', ['e-1', 'e-2']),
          labelled(ResourceType.EQUIPMENT, 'b', ['e-1']),
        ],
        active,
      ),
    ).not.toThrow();
  });

  it('still reports quantity-exceeds-candidates for one requirement over a small pool', () => {
    expect(() =>
      assertResourceRequirementsAvailable(
        [labelled(ResourceType.EQUIPMENT, null, ['e-1'], 2)],
        active,
      ),
    ).toThrow(ResourceRequirementInvalidError);
  });
});
