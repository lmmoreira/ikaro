import { ServiceLegInvalidError } from './errors/booking-domain.error';
import { ResourceRequirement } from './resource-requirement';
import { ResourceType } from './resource.types';
import { ServiceLeg } from './service-leg';

const REQUIREMENT = ResourceRequirement.create({
  type: ResourceType.ROOM,
  selectionMode: 'AUTO_ANY',
});

describe('ServiceLeg', () => {
  describe('create()', () => {
    it('creates with the given fields, defaulting transitionGapAfterMinutes to 0', () => {
      const leg = ServiceLeg.create({
        legIndex: 0,
        name: 'Sauna',
        durationMinutes: 20,
        resourceRequirements: [REQUIREMENT],
      });
      expect(leg.legIndex).toBe(0);
      expect(leg.name).toBe('Sauna');
      expect(leg.durationMinutes).toBe(20);
      expect(leg.transitionGapAfterMinutes).toBe(0);
      expect(leg.resourceRequirements).toHaveLength(1);
    });

    it('throws when durationMinutes is zero or negative', () => {
      expect(() =>
        ServiceLeg.create({
          legIndex: 0,
          name: 'Sauna',
          durationMinutes: 0,
          resourceRequirements: [REQUIREMENT],
        }),
      ).toThrow(ServiceLegInvalidError);
    });

    it('throws when resourceRequirements is empty', () => {
      expect(() =>
        ServiceLeg.create({
          legIndex: 0,
          name: 'Sauna',
          durationMinutes: 20,
          resourceRequirements: [],
        }),
      ).toThrow(ServiceLegInvalidError);
    });

    it('throws when name is empty or whitespace-only', () => {
      expect(() =>
        ServiceLeg.create({
          legIndex: 0,
          name: '   ',
          durationMinutes: 20,
          resourceRequirements: [REQUIREMENT],
        }),
      ).toThrow(ServiceLegInvalidError);
    });

    it('trims whitespace from name', () => {
      const leg = ServiceLeg.create({
        legIndex: 0,
        name: '  Sauna  ',
        durationMinutes: 20,
        resourceRequirements: [REQUIREMENT],
      });
      expect(leg.name).toBe('Sauna');
    });

    it('throws when legIndex is negative', () => {
      expect(() =>
        ServiceLeg.create({
          legIndex: -1,
          name: 'Sauna',
          durationMinutes: 20,
          resourceRequirements: [REQUIREMENT],
        }),
      ).toThrow(ServiceLegInvalidError);
    });

    it('throws when transitionGapAfterMinutes is negative', () => {
      expect(() =>
        ServiceLeg.create({
          legIndex: 0,
          name: 'Sauna',
          durationMinutes: 20,
          resourceRequirements: [REQUIREMENT],
          transitionGapAfterMinutes: -1,
        }),
      ).toThrow(ServiceLegInvalidError);
    });

    it('allows transitionGapAfterMinutes of zero', () => {
      const leg = ServiceLeg.create({
        legIndex: 0,
        name: 'Sauna',
        durationMinutes: 20,
        resourceRequirements: [REQUIREMENT],
        transitionGapAfterMinutes: 0,
      });
      expect(leg.transitionGapAfterMinutes).toBe(0);
    });
  });

  describe('reconstitute()', () => {
    it('reconstructs a leg with its nested resource requirements', () => {
      const leg = ServiceLeg.reconstitute({
        id: 'leg-1',
        legIndex: 1,
        name: 'Massagem',
        durationMinutes: 50,
        transitionGapAfterMinutes: 5,
        resourceRequirements: [REQUIREMENT.toJSON()],
      });
      expect(leg.id).toBe('leg-1');
      expect(leg.resourceRequirements).toHaveLength(1);
      expect(leg.resourceRequirements[0].type).toBe(ResourceType.ROOM);
    });
  });

  describe('toJSON()', () => {
    it('serializes the leg and its nested requirements', () => {
      const leg = ServiceLeg.create({
        legIndex: 0,
        name: 'Sauna',
        durationMinutes: 20,
        resourceRequirements: [REQUIREMENT],
        transitionGapAfterMinutes: 10,
      });
      expect(leg.toJSON()).toEqual({
        id: leg.id,
        legIndex: 0,
        name: 'Sauna',
        durationMinutes: 20,
        transitionGapAfterMinutes: 10,
        resourceRequirements: [REQUIREMENT.toJSON()],
      });
    });
  });
});
