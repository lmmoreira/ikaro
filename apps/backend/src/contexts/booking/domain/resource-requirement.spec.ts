import { ResourceRequirementInvalidError } from './errors/booking-domain.error';
import { ResourceRequirement } from './resource-requirement';
import { ResourceType } from './resource.types';

describe('ResourceRequirement', () => {
  describe('create()', () => {
    it('creates with defaults: requiredQuantity=1, resourcePoolIds=null', () => {
      const req = ResourceRequirement.create({
        type: ResourceType.STAFF,
        selectionMode: 'AUTO_ANY',
      });
      expect(req.type).toBe(ResourceType.STAFF);
      expect(req.selectionMode).toBe('AUTO_ANY');
      expect(req.requiredQuantity).toBe(1);
      expect(req.resourcePoolIds).toBeNull();
    });

    it('accepts an explicit resourcePoolIds restriction', () => {
      const req = ResourceRequirement.create({
        type: ResourceType.ROOM,
        selectionMode: 'CUSTOMER_CHOICE',
        resourcePoolIds: ['r1', 'r2'],
      });
      expect(req.resourcePoolIds).toEqual(['r1', 'r2']);
    });

    it('mints an id when none is supplied and keeps a supplied one', () => {
      const minted = ResourceRequirement.create({
        type: ResourceType.STAFF,
        selectionMode: 'AUTO_ANY',
      });
      expect(minted.id).toMatch(/^[0-9a-f-]{36}$/);
      const kept = ResourceRequirement.create({
        id: 'fixed-id',
        type: ResourceType.STAFF,
        selectionMode: 'AUTO_ANY',
      });
      expect(kept.id).toBe('fixed-id');
    });

    it('trims the label, turns a blank one into null and rejects one over 80 characters', () => {
      const base = { type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' } as const;
      expect(ResourceRequirement.create({ ...base, label: '  Lighting kit ' }).label).toBe(
        'Lighting kit',
      );
      expect(ResourceRequirement.create({ ...base, label: '   ' }).label).toBeNull();
      expect(() => ResourceRequirement.create({ ...base, label: 'x'.repeat(81) })).toThrow(
        ResourceRequirementInvalidError,
      );
      expect(ResourceRequirement.create({ ...base, label: 'x'.repeat(80) }).label).toHaveLength(80);
    });

    it('throws when requiredQuantity is zero or negative', () => {
      expect(() =>
        ResourceRequirement.create({
          type: ResourceType.STAFF,
          selectionMode: 'AUTO_ANY',
          requiredQuantity: 0,
        }),
      ).toThrow(ResourceRequirementInvalidError);
    });
  });

  describe('reconstitute()', () => {
    it('reconstructs without validation', () => {
      const req = ResourceRequirement.reconstitute({
        id: 'req-1',
        label: 'Camera',
        type: ResourceType.EQUIPMENT,
        selectionMode: 'NONE',
        resourcePoolIds: null,
        requiredQuantity: 1,
      });
      expect(req.type).toBe(ResourceType.EQUIPMENT);
      expect(req.id).toBe('req-1');
      expect(req.label).toBe('Camera');
    });
  });

  describe('toJSON()', () => {
    it('returns a plain serializable object', () => {
      const req = ResourceRequirement.create({
        type: ResourceType.STAFF,
        selectionMode: 'AUTO_ANY',
      });
      expect(req.toJSON()).toEqual({
        id: req.id,
        label: null,
        type: ResourceType.STAFF,
        selectionMode: 'AUTO_ANY',
        resourcePoolIds: null,
        requiredQuantity: 1,
      });
    });
  });
});
