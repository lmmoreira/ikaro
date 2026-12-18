import { ServiceBuilder } from '../../../../test/builders/booking/index';
import {
  BookingResourceRequirementUnknownError,
  BookingServiceResourceTypeUnavailableError,
} from '../../domain/errors/booking-domain.error';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { ServiceLeg } from '../../domain/service-leg';
import {
  locateRequirements,
  resolveResourceSelections,
  resolveWriteSelections,
} from './resource-selection-resolution.helpers';

const TENANT = '10000000-0000-4000-8000-0000000072b1';
const RESOURCE = '10000000-0000-4000-8000-0000000072c1';

const choice = (type: ResourceType, label?: string) =>
  ResourceRequirement.create({ type, selectionMode: 'CUSTOMER_CHOICE', label });

describe('resolveResourceSelections()', () => {
  const service = (requirements: ResourceRequirement[]) =>
    new ServiceBuilder().withTenantId(TENANT).withResourceRequirements(requirements).build();

  it('passes a pick by requirement id through when a requested service holds that requirement', () => {
    const lighting = choice(ResourceType.EQUIPMENT, 'Lighting');
    const camera = choice(ResourceType.EQUIPMENT, 'Camera');
    const kit = service([lighting, camera]);

    const result = resolveResourceSelections(
      [{ requirementId: camera.id, resourceId: RESOURCE }],
      [kit],
      { unmatchedLegacy: 'ignore' },
    );

    expect(result).toEqual([{ requirementId: camera.id, resourceId: RESOURCE }]);
  });

  it('rejects an id no requested service holds, which also covers another tenant', () => {
    const kit = service([choice(ResourceType.STAFF)]);

    expect(() =>
      resolveResourceSelections(
        [{ requirementId: '10000000-0000-4000-8000-0000000072d1', resourceId: RESOURCE }],
        [kit],
        { unmatchedLegacy: 'ignore' },
      ),
    ).toThrow(BookingResourceRequirementUnknownError);
  });

  it('keeps a known id of a requirement that is not a choice (a write ignores it later)', () => {
    const automatic = ResourceRequirement.create({
      type: ResourceType.ROOM,
      selectionMode: 'AUTO_ANY',
    });
    const room = service([automatic]);

    expect(
      resolveResourceSelections([{ requirementId: automatic.id, resourceId: RESOURCE }], [room], {
        unmatchedLegacy: 'ignore',
      }),
    ).toEqual([{ requirementId: automatic.id, resourceId: RESOURCE }]);
  });

  describe('the legacy { serviceId, legIndex, resourceType } pick', () => {
    it('resolves to the one CUSTOMER_CHOICE requirement of that service and type', () => {
      const staff = choice(ResourceType.STAFF);
      const kit = service([staff, choice(ResourceType.EQUIPMENT)]);

      const result = resolveResourceSelections(
        [{ serviceId: kit.id, resourceType: ResourceType.STAFF, resourceId: RESOURCE }],
        [kit],
        { unmatchedLegacy: 'ignore' },
      );

      expect(result).toEqual([{ requirementId: staff.id, resourceId: RESOURCE }]);
    });

    it('resolves a legged pick to the requirement of its own leg only', () => {
      const first = choice(ResourceType.STAFF);
      const second = choice(ResourceType.STAFF);
      const journey = new ServiceBuilder()
        .withTenantId(TENANT)
        .withLegs([
          ServiceLeg.create({
            legIndex: 0,
            name: 'One',
            durationMinutes: 30,
            resourceRequirements: [first],
          }),
          ServiceLeg.create({
            legIndex: 1,
            name: 'Two',
            durationMinutes: 30,
            resourceRequirements: [second],
          }),
        ])
        .build();

      const result = resolveResourceSelections(
        [
          {
            serviceId: journey.id,
            legIndex: 1,
            resourceType: ResourceType.STAFF,
            resourceId: RESOURCE,
          },
        ],
        [journey],
        { unmatchedLegacy: 'ignore' },
      );

      expect(result).toEqual([{ requirementId: second.id, resourceId: RESOURCE }]);
    });

    it('is ambiguous, a 422, when the service holds two choices of that type', () => {
      const kit = service([
        choice(ResourceType.EQUIPMENT, 'Lighting'),
        choice(ResourceType.EQUIPMENT, 'Camera'),
      ]);

      expect(() =>
        resolveResourceSelections(
          [{ serviceId: kit.id, resourceType: ResourceType.EQUIPMENT, resourceId: RESOURCE }],
          [kit],
          { unmatchedLegacy: 'ignore' },
        ),
      ).toThrow(BookingResourceRequirementUnknownError);
    });

    it('matching nothing is ignored on a write and rejected on an availability read', () => {
      const kit = service([choice(ResourceType.STAFF)]);
      const pick = { serviceId: kit.id, resourceType: ResourceType.ROOM, resourceId: RESOURCE };

      expect(resolveResourceSelections([pick], [kit], { unmatchedLegacy: 'ignore' })).toEqual([]);
      expect(() => resolveResourceSelections([pick], [kit], { unmatchedLegacy: 'reject' })).toThrow(
        BookingServiceResourceTypeUnavailableError,
      );
    });
  });

  it('returns nothing for an absent or empty list', () => {
    const kit = service([choice(ResourceType.STAFF)]);

    expect(resolveResourceSelections(undefined, [kit], { unmatchedLegacy: 'reject' })).toEqual([]);
    expect(resolveResourceSelections([], [kit], { unmatchedLegacy: 'reject' })).toEqual([]);
  });
});

describe('resolveWriteSelections()', () => {
  it('ignores a legacy pick that matches no choice, as a booking write always has', () => {
    const kit = new ServiceBuilder()
      .withTenantId(TENANT)
      .withResourceRequirements([choice(ResourceType.STAFF)])
      .build();

    expect(
      resolveWriteSelections(
        [{ serviceId: kit.id, resourceType: ResourceType.ROOM, resourceId: RESOURCE }],
        new Map([[kit.id, kit]]),
      ),
    ).toEqual([]);
  });
});

describe('locateRequirements()', () => {
  it('lists flat requirements with a null leg and legged ones with their leg index', () => {
    const flat = choice(ResourceType.STAFF);
    const legged = choice(ResourceType.ROOM);
    const flatService = new ServiceBuilder().withResourceRequirements([flat]).build();
    const leggedService = new ServiceBuilder()
      .withLegs([
        ServiceLeg.create({
          legIndex: 3,
          name: 'Leg',
          durationMinutes: 30,
          resourceRequirements: [legged],
        }),
      ])
      .build();

    expect(locateRequirements(flatService)).toEqual([{ legIndex: null, requirement: flat }]);
    expect(locateRequirements(leggedService)).toEqual([{ legIndex: 3, requirement: legged }]);
  });
});
