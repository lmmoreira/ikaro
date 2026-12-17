import { ServiceBuilder } from '../../../../test/builders/booking/index';
import { ResourceType } from '../../domain/resource.types';
import { Service } from '../../domain/service.aggregate';
import { toChildEntities } from './typeorm-service-child-entities.mapper';
import { toDomain, toEntity } from './typeorm-service.mapper';

const TENANT = 'tenant-1';
const ACTIVE = new Map([
  [ResourceType.STAFF, new Set(['staff-1'])],
  [ResourceType.ROOM, new Set(['room-1'])],
  [ResourceType.EQUIPMENT, new Set(['equipment-1'])],
]);

function roundTrip(service: Service): Service {
  return toDomain(toEntity(service), 'BRL', toChildEntities(service));
}

describe('toChildEntities / toDomain: requirement and leg identity (TD72)', () => {
  it('writes each flat requirement under its own id with its label and its position', () => {
    const service = new ServiceBuilder().withTenantId(TENANT).build();
    service.setResourceRequirements(
      [
        { type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY', label: 'Lighting kit' },
        { type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
      ],
      ACTIVE,
    );

    const { requirements } = toChildEntities(service);

    expect(requirements.map((row) => row.id)).toEqual(
      service.resourceRequirements.map((r) => r.id),
    );
    expect(requirements.map((row) => row.label)).toEqual(['Lighting kit', null]);
    expect(requirements.map((row) => row.position)).toEqual([0, 1]);
  });

  it('gives every leg and every leg requirement its own id, label and position', () => {
    const service = new ServiceBuilder().withTenantId(TENANT).build();
    const draft = (legIndex: number) => ({
      legIndex,
      name: `Leg ${legIndex}`,
      durationMinutes: 20,
      resourceRequirements: [
        { type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' as const, label: 'Therapist' },
        { type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' as const },
      ],
    });
    service.setLegs([draft(0), draft(1)], ACTIVE);

    const { legs, legRequirements } = toChildEntities(service);

    expect(legs.map((row) => row.id)).toEqual((service.legs ?? []).map((leg) => leg.id));
    expect(legRequirements).toHaveLength(4);
    expect(legRequirements.map((row) => row.position)).toEqual([0, 1, 0, 1]);
    expect(legRequirements.map((row) => row.label)).toEqual(['Therapist', null, 'Therapist', null]);
  });

  it('reads the same ids, labels and order back from the rows it wrote', () => {
    const service = new ServiceBuilder().withTenantId(TENANT).build();
    service.setResourceRequirements(
      [
        { type: ResourceType.ROOM, selectionMode: 'AUTO_ANY', label: 'Studio' },
        { type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
      ],
      ACTIVE,
    );

    const restored = roundTrip(service);

    expect(restored.resourceRequirements.map((r) => [r.id, r.label, r.type])).toEqual(
      service.resourceRequirements.map((r) => [r.id, r.label, r.type]),
    );
  });

  it('reads legs back with their ids and each leg requirement with its id and label', () => {
    const service = new ServiceBuilder().withTenantId(TENANT).build();
    const draft = (legIndex: number) => ({
      legIndex,
      name: `Leg ${legIndex}`,
      durationMinutes: 20,
      resourceRequirements: [
        { type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' as const, label: 'Therapist' },
      ],
    });
    service.setLegs([draft(0), draft(1)], ACTIVE);

    const restored = roundTrip(service);

    expect((restored.legs ?? []).map((leg) => leg.id)).toEqual(
      (service.legs ?? []).map((leg) => leg.id),
    );
    expect(
      (restored.legs ?? []).flatMap((leg) => leg.resourceRequirements.map((r) => [r.id, r.label])),
    ).toEqual(
      (service.legs ?? []).flatMap((leg) => leg.resourceRequirements.map((r) => [r.id, r.label])),
    );
  });
});
