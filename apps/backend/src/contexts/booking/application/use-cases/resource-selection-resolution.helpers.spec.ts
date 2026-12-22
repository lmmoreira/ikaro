import { ServiceBuilder } from '../../../../test/builders/booking/index';
import { BookingResourceRequirementUnknownError } from '../../domain/errors/booking-domain.error';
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
    );

    expect(result).toEqual([{ requirementId: camera.id, resourceId: RESOURCE }]);
  });

  it('keeps the picks of two same-type requirements apart', () => {
    const lighting = choice(ResourceType.EQUIPMENT, 'Lighting');
    const camera = choice(ResourceType.EQUIPMENT, 'Camera');
    const kit = service([lighting, camera]);
    const lightingResource = '10000000-0000-4000-8000-0000000072c2';

    const result = resolveResourceSelections(
      [
        { requirementId: lighting.id, resourceId: lightingResource },
        { requirementId: camera.id, resourceId: RESOURCE },
      ],
      [kit],
    );

    expect(result).toEqual([
      { requirementId: lighting.id, resourceId: lightingResource },
      { requirementId: camera.id, resourceId: RESOURCE },
    ]);
  });

  it('rejects an id no requested service holds, which also covers another tenant', () => {
    const kit = service([choice(ResourceType.STAFF)]);
    const otherTenantRequirement = service([choice(ResourceType.STAFF)]).resourceRequirements[0];

    expect(() =>
      resolveResourceSelections(
        [{ requirementId: otherTenantRequirement.id, resourceId: RESOURCE }],
        [kit],
      ),
    ).toThrow(BookingResourceRequirementUnknownError);
    expect(() =>
      resolveResourceSelections(
        [{ requirementId: '10000000-0000-4000-8000-0000000072d1', resourceId: RESOURCE }],
        [kit],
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
      resolveResourceSelections([{ requirementId: automatic.id, resourceId: RESOURCE }], [room]),
    ).toEqual([{ requirementId: automatic.id, resourceId: RESOURCE }]);
  });

  it('finds a legged requirement by its id', () => {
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

    expect(
      resolveResourceSelections([{ requirementId: second.id, resourceId: RESOURCE }], [journey]),
    ).toEqual([{ requirementId: second.id, resourceId: RESOURCE }]);
  });

  it('returns nothing for an absent or empty list', () => {
    const kit = service([choice(ResourceType.STAFF)]);

    expect(resolveResourceSelections(undefined, [kit])).toEqual([]);
    expect(resolveResourceSelections([], [kit])).toEqual([]);
  });
});

describe('resolveWriteSelections()', () => {
  it('resolves the picks against the services of the booking', () => {
    const staff = choice(ResourceType.STAFF);
    const kit = new ServiceBuilder().withTenantId(TENANT).withResourceRequirements([staff]).build();

    expect(
      resolveWriteSelections(
        [{ requirementId: staff.id, resourceId: RESOURCE }],
        new Map([[kit.id, kit]]),
      ),
    ).toEqual([{ requirementId: staff.id, resourceId: RESOURCE }]);
  });

  it('rejects an id none of the booking services holds', () => {
    const kit = new ServiceBuilder()
      .withTenantId(TENANT)
      .withResourceRequirements([choice(ResourceType.STAFF)])
      .build();

    expect(() =>
      resolveWriteSelections(
        [{ requirementId: '10000000-0000-4000-8000-0000000072d1', resourceId: RESOURCE }],
        new Map([[kit.id, kit]]),
      ),
    ).toThrow(BookingResourceRequirementUnknownError);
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
