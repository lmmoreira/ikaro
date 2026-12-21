import { describe, expect, it } from 'vitest';
import type { ResourceResponse, ResourceType } from '@ikaro/types';
import type { EditableRequirement } from './editable-service-items';
import {
  addRequirement,
  canAddRequirement,
  combinedDemandShortfall,
  hasCombinedDemandShortfall,
  hasLabelError,
  labelErrorAt,
  poolOverlapOf,
  removeRequirementAt,
  replaceRequirementAt,
  requirementErrorTarget,
  requirementFieldPath,
  rowsOfType,
  toggleRequirementType,
} from './requirement-rows';

function resource(id: string, type: ResourceType, name = id): ResourceResponse {
  return {
    id,
    type,
    refId: null,
    name,
    workingHours: null,
    turnoverMinutes: 0,
    maxCapacity: null,
    isActive: true,
  };
}

function requirement(
  type: ResourceType,
  patch: Partial<EditableRequirement> = {},
): EditableRequirement {
  return {
    type,
    selectionMode: 'AUTO_ANY',
    resourcePoolIds: null,
    requiredQuantity: 1,
    ...patch,
  };
}

const KIT = resource('kit', 'EQUIPMENT', 'Softbox kit');
const CAMERA_A = resource('cam-a', 'EQUIPMENT', 'Camera A');
const CAMERA_B = resource('cam-b', 'EQUIPMENT', 'Camera B');

describe('requirement rows', () => {
  describe('rowsOfType', () => {
    it('numbers the rows of one type and keeps each row index in the whole list', () => {
      const list = [
        requirement('LOCATION'),
        requirement('EQUIPMENT', { id: 'a' }),
        requirement('STAFF'),
        requirement('EQUIPMENT', { id: 'b' }),
      ];

      expect(rowsOfType(list, 'EQUIPMENT').map((row) => [row.index, row.ordinal])).toEqual([
        [1, 1],
        [3, 2],
      ]);
    });
  });

  describe('addRequirement', () => {
    it('adds after the last row of the same type', () => {
      const list = [requirement('EQUIPMENT', { id: 'a' }), requirement('EQUIPMENT', { id: 'b' })];
      const next = addRequirement(list, 'EQUIPMENT');

      expect(next).toHaveLength(3);
      expect(next[2]).toMatchObject({ type: 'EQUIPMENT', requiredQuantity: 1 });
      expect(next[2]?.id).toBeUndefined();
    });

    it('puts a newly ticked type in type order, whichever was ticked first', () => {
      const list = [requirement('LOCATION'), requirement('EQUIPMENT')];

      expect(addRequirement(list, 'STAFF').map((item) => item.type)).toEqual([
        'LOCATION',
        'STAFF',
        'EQUIPMENT',
      ]);
      expect(addRequirement(list, 'ROOM').map((item) => item.type)).toEqual([
        'LOCATION',
        'ROOM',
        'EQUIPMENT',
      ]);
    });

    it('appends a type that ranks after every row', () => {
      expect(addRequirement([requirement('STAFF')], 'EQUIPMENT').map((i) => i.type)).toEqual([
        'STAFF',
        'EQUIPMENT',
      ]);
    });

    it('does not change the list it was given', () => {
      const list = [requirement('STAFF')];
      addRequirement(list, 'STAFF');
      expect(list).toHaveLength(1);
    });
  });

  describe('canAddRequirement', () => {
    it('allows up to four rows of a type and no more', () => {
      const three = Array.from({ length: 3 }, () => requirement('EQUIPMENT'));
      const four = [...three, requirement('EQUIPMENT')];

      expect(canAddRequirement(three, 'EQUIPMENT')).toBe(true);
      expect(canAddRequirement(four, 'EQUIPMENT')).toBe(false);
      expect(canAddRequirement(four, 'STAFF')).toBe(true);
    });
  });

  describe('removeRequirementAt blank label', () => {
    it('clears a blank label left on the row that becomes the lone one of its type', () => {
      const list = [
        requirement('EQUIPMENT', { id: 'a', label: '  ' }),
        requirement('EQUIPMENT', { id: 'b', label: 'Camera' }),
      ];

      expect(removeRequirementAt(list, 1)[0]?.label).toBeNull();
    });

    it('keeps a real label, and a blank one while its type still repeats', () => {
      const labelled = [
        requirement('EQUIPMENT', { id: 'a', label: 'Kit' }),
        requirement('EQUIPMENT', { id: 'b', label: 'Camera' }),
      ];
      const three = [...labelled, requirement('EQUIPMENT', { id: 'c', label: '' })];

      expect(removeRequirementAt(labelled, 1)[0]?.label).toBe('Kit');
      expect(removeRequirementAt(three, 1).find((item) => item.id === 'c')?.label).toBe('');
    });
  });

  describe('removeRequirementAt / replaceRequirementAt', () => {
    it('removes and replaces one row by its index, leaving the others untouched', () => {
      const list = [requirement('EQUIPMENT', { id: 'a' }), requirement('EQUIPMENT', { id: 'b' })];

      expect(removeRequirementAt(list, 0).map((item) => item.id)).toEqual(['b']);
      expect(
        replaceRequirementAt(list, 1, { ...list[1]!, requiredQuantity: 2 }).map(
          (item) => item.requiredQuantity,
        ),
      ).toEqual([1, 2]);
    });
  });

  describe('toggleRequirementType', () => {
    it('ticking adds the first row and ticking again changes nothing', () => {
      const once = toggleRequirementType([], 'ROOM', true);

      expect(once).toHaveLength(1);
      expect(toggleRequirementType(once, 'ROOM', true)).toHaveLength(1);
    });

    it('unticking removes the lone row of that type only', () => {
      const list = [requirement('LOCATION'), requirement('STAFF')];

      expect(toggleRequirementType(list, 'STAFF', false).map((item) => item.type)).toEqual([
        'LOCATION',
      ]);
    });

    it('never drops a type that holds two or more rows', () => {
      const list = [requirement('EQUIPMENT', { id: 'a' }), requirement('EQUIPMENT', { id: 'b' })];

      expect(toggleRequirementType(list, 'EQUIPMENT', false)).toHaveLength(2);
    });
  });

  describe('labelErrorAt', () => {
    it('needs no label on a lone requirement', () => {
      expect(labelErrorAt([requirement('EQUIPMENT')], 0)).toBeNull();
    });

    it('requires a label on every row once the type repeats', () => {
      const list = [
        requirement('EQUIPMENT', { label: 'Kit' }),
        requirement('EQUIPMENT', { label: '   ' }),
        requirement('EQUIPMENT'),
      ];

      expect(labelErrorAt(list, 0)).toBeNull();
      expect(labelErrorAt(list, 1)).toBe('required');
      expect(labelErrorAt(list, 2)).toBe('required');
    });

    it('flags a duplicate label per type, trimmed and case-insensitive', () => {
      const list = [
        requirement('EQUIPMENT', { label: 'Kit' }),
        requirement('EQUIPMENT', { label: '  kit ' }),
        requirement('STAFF', { label: 'Kit' }),
        requirement('STAFF', { label: 'Other' }),
      ];

      expect(labelErrorAt(list, 0)).toBe('duplicate');
      expect(labelErrorAt(list, 1)).toBe('duplicate');
      expect(labelErrorAt(list, 2)).toBeNull();
    });

    it('hasLabelError is true when any row has an error', () => {
      expect(hasLabelError([requirement('EQUIPMENT')])).toBe(false);
      expect(
        hasLabelError([requirement('EQUIPMENT'), requirement('EQUIPMENT', { label: 'x' })]),
      ).toBe(true);
    });
  });

  describe('requirementFieldPath', () => {
    it('builds the backend path for a flat service and for a leg by its legIndex', () => {
      expect(requirementFieldPath(null, 2, 'label')).toBe('resourceRequirements.2.label');
      expect(requirementFieldPath(3, 1, 'requiredQuantity')).toBe(
        'legs.3.resourceRequirements.1.requiredQuantity',
      );
    });
  });

  describe('requirementErrorTarget', () => {
    it('keeps the label and quantity fields and shows any other row property on the label', () => {
      expect(requirementErrorTarget('resourceRequirements.1.label')).toBe(
        'resourceRequirements.1.label',
      );
      expect(requirementErrorTarget('legs.2.resourceRequirements.0.requiredQuantity')).toBe(
        'legs.2.resourceRequirements.0.requiredQuantity',
      );
      expect(requirementErrorTarget('legs.2.resourceRequirements.0.id')).toBe(
        'legs.2.resourceRequirements.0.label',
      );
      expect(requirementErrorTarget('resourceRequirements.4.type')).toBe(
        'resourceRequirements.4.label',
      );
    });

    it('is null for a field that is not a requirement row', () => {
      expect(requirementErrorTarget('bufferAfterMinutes')).toBeNull();
      expect(requirementErrorTarget('resourceRequirements')).toBeNull();
    });
  });

  describe('combinedDemandShortfall', () => {
    const available = [KIT, CAMERA_A, CAMERA_B];

    it('is null for a lone requirement (its own quantity check covers it)', () => {
      expect(
        combinedDemandShortfall(
          [requirement('EQUIPMENT', { requiredQuantity: 5 })],
          'EQUIPMENT',
          available,
        ),
      ).toBeNull();
    });

    it('reports the demand when the rows ask for more than their pools hold together', () => {
      const list = [
        requirement('EQUIPMENT', { resourcePoolIds: ['cam-a'] }),
        requirement('EQUIPMENT', { resourcePoolIds: ['cam-a'] }),
      ];

      expect(combinedDemandShortfall(list, 'EQUIPMENT', available)).toEqual({
        demand: 2,
        candidates: 1,
      });
      expect(hasCombinedDemandShortfall(list, available)).toBe(true);
    });

    it('accepts overlapping pools whose union is big enough', () => {
      const list = [
        requirement('EQUIPMENT', { resourcePoolIds: ['cam-a', 'cam-b'] }),
        requirement('EQUIPMENT', { resourcePoolIds: ['cam-a'] }),
      ];

      expect(combinedDemandShortfall(list, 'EQUIPMENT', available)).toBeNull();
      expect(hasCombinedDemandShortfall(list, available)).toBe(false);
    });

    it('reads an unset pool as every active resource of the type', () => {
      const list = [requirement('EQUIPMENT'), requirement('EQUIPMENT', { requiredQuantity: 2 })];

      expect(combinedDemandShortfall(list, 'EQUIPMENT', available)).toBeNull();
      expect(combinedDemandShortfall(list, 'EQUIPMENT', [KIT, CAMERA_A])).toEqual({
        demand: 3,
        candidates: 2,
      });
    });
  });

  describe('poolOverlapOf', () => {
    const available = [KIT, CAMERA_A, CAMERA_B];

    it('names the first shared resource and the other row', () => {
      const list = [
        requirement('EQUIPMENT', { resourcePoolIds: ['cam-a', 'cam-b'] }),
        requirement('EQUIPMENT', { resourcePoolIds: ['cam-b', 'kit'] }),
      ];

      expect(poolOverlapOf(list, 0, available)).toEqual({
        resourceName: 'Camera B',
        otherOrdinal: 2,
      });
      expect(poolOverlapOf(list, 1, available)).toEqual({
        resourceName: 'Camera B',
        otherOrdinal: 1,
      });
    });

    it('is null for disjoint pools, an unset pool and a lone row', () => {
      const disjoint = [
        requirement('EQUIPMENT', { resourcePoolIds: ['kit'] }),
        requirement('EQUIPMENT', { resourcePoolIds: ['cam-a'] }),
      ];

      expect(poolOverlapOf(disjoint, 0, available)).toBeNull();
      expect(
        poolOverlapOf([requirement('EQUIPMENT'), requirement('EQUIPMENT')], 0, available),
      ).toBeNull();
      expect(poolOverlapOf([requirement('EQUIPMENT')], 0, available)).toBeNull();
    });
  });
});
