import { EntityManager, In } from 'typeorm';
import { ServiceBuilder } from '../../../../test/builders/booking/index';
import { ResourceType } from '../../domain/resource.types';
import { Service } from '../../domain/service.aggregate';
import { ServiceClassResourcePoolEntity } from '../entities/service-class-resource-pool.entity';
import {
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegResourceRequirementPoolEntity,
} from '../entities/service-leg.entity';
import {
  ServiceResourceRequirementEntity,
  ServiceResourceRequirementPoolEntity,
} from '../entities/service-resource-requirement.entity';
import { syncServiceChildren } from './typeorm-service-child-sync';

const TENANT = 'tenant-1';
const ROOM_ID = 'room-1';
const ACTIVE = new Map([[ResourceType.ROOM, new Set([ROOM_ID])]]);

interface StoredRows {
  requirements?: { id: string; resourceType: ResourceType }[];
  legs?: { id: string; legIndex: number }[];
  legRequirements?: { id: string; resourceType: ResourceType }[];
}

function managerStoring(stored: StoredRows): {
  manager: EntityManager;
  find: jest.Mock;
  save: jest.Mock;
  remove: jest.Mock;
} {
  const find = jest.fn((entity: unknown) => {
    if (entity === ServiceResourceRequirementEntity)
      return Promise.resolve(stored.requirements ?? []);
    if (entity === ServiceLegEntity) return Promise.resolve(stored.legs ?? []);
    if (entity === ServiceLegResourceRequirementEntity) {
      return Promise.resolve(stored.legRequirements ?? []);
    }
    return Promise.resolve([]);
  });
  const save = jest.fn().mockResolvedValue(undefined);
  const remove = jest.fn().mockResolvedValue(undefined);
  return {
    // EntityManager is a large TypeORM class the sync only calls three methods on (find, save, delete),
    // so a three-method stub cast to it is the intended test double; nothing here hides a type error.
    manager: { find, save, delete: remove } as unknown as EntityManager,
    find,
    save,
    remove,
  };
}

function flatService(type: ResourceType = ResourceType.ROOM, pooled = true): Service {
  const service = new ServiceBuilder().withTenantId(TENANT).build();
  service.setResourceRequirements(
    [
      {
        type,
        selectionMode: pooled ? 'CUSTOMER_CHOICE' : 'AUTO_ANY',
        resourcePoolIds: pooled ? [ROOM_ID] : undefined,
      },
    ],
    ACTIVE,
  );
  return service;
}

function leggedService(): Service {
  const service = new ServiceBuilder().withTenantId(TENANT).build();
  const draft = (legIndex: number) => ({
    legIndex,
    name: `Leg ${legIndex}`,
    durationMinutes: 20,
    resourceRequirements: [
      {
        type: ResourceType.ROOM,
        selectionMode: 'CUSTOMER_CHOICE' as const,
        resourcePoolIds: [ROOM_ID],
      },
    ],
  });
  service.setLegs([draft(0), draft(1)], ACTIVE);
  return service;
}

function deletedWith(remove: jest.Mock, entity: unknown): unknown[] {
  return remove.mock.calls.filter(([target]) => target === entity).map(([, where]) => where);
}

describe('syncServiceChildren', () => {
  it('replaces the pool rows of a requirement that survives and deletes nothing else of it', async () => {
    const service = flatService();
    const [requirement] = service.resourceRequirements;
    const { manager, remove } = managerStoring({
      requirements: [{ id: requirement.id, resourceType: ResourceType.ROOM }],
    });

    await syncServiceChildren(manager, service);

    expect(deletedWith(remove, ServiceResourceRequirementEntity)).toEqual([]);
    expect(deletedWith(remove, ServiceResourceRequirementPoolEntity)).toEqual([
      { tenantId: TENANT, requirementId: In([requirement.id]) },
    ]);
  });

  it('updates a requirement whose type changed in place: same row, nothing deleted, its pool rows replaced', async () => {
    const service = flatService();
    const [requirement] = service.resourceRequirements;
    const { manager, remove, save } = managerStoring({
      requirements: [{ id: requirement.id, resourceType: ResourceType.STAFF }],
    });

    await syncServiceChildren(manager, service);

    // The type is no longer a unique key, so a retype never deletes the row: whatever points at the
    // requirement (a recurring schedule's pick) keeps pointing at it.
    expect(deletedWith(remove, ServiceResourceRequirementEntity)).toEqual([]);
    expect(deletedWith(remove, ServiceResourceRequirementPoolEntity)).toEqual([
      { tenantId: TENANT, requirementId: In([requirement.id]) },
    ]);
    expect(save).toHaveBeenCalledWith(
      ServiceResourceRequirementEntity,
      expect.arrayContaining([
        expect.objectContaining({ id: requirement.id, resourceType: ResourceType.ROOM }),
      ]),
    );
  });

  it('deletes a stored requirement the service no longer holds', async () => {
    const service = flatService(ResourceType.ROOM, false);
    const { manager, remove } = managerStoring({
      requirements: [{ id: 'removed-requirement', resourceType: ResourceType.EQUIPMENT }],
    });

    await syncServiceChildren(manager, service);

    expect(deletedWith(remove, ServiceResourceRequirementEntity)).toEqual([
      { tenantId: TENANT, id: In(['removed-requirement']) },
    ]);
  });

  it('deletes a leg whose index changed and does not replace the pools of what it cascades to', async () => {
    const service = leggedService();
    const [movedLeg, keptLeg] = service.legs ?? [];
    const { manager, remove } = managerStoring({
      legs: [
        { id: movedLeg.id, legIndex: 7 },
        { id: keptLeg.id, legIndex: keptLeg.legIndex },
      ],
      legRequirements: [
        ...movedLeg.resourceRequirements.map((r) => ({ id: r.id, resourceType: r.type })),
        ...keptLeg.resourceRequirements.map((r) => ({ id: r.id, resourceType: r.type })),
      ],
    });

    await syncServiceChildren(manager, service);

    expect(deletedWith(remove, ServiceLegEntity)).toEqual([
      { tenantId: TENANT, id: In([movedLeg.id]) },
    ]);
    expect(deletedWith(remove, ServiceLegResourceRequirementPoolEntity)).toEqual([
      {
        tenantId: TENANT,
        requirementId: In(keptLeg.resourceRequirements.map((r) => r.id)),
      },
    ]);
  });

  it('deletes only after reading, and saves the full desired state after every delete', async () => {
    const service = leggedService();
    const { manager, find, save, remove } = managerStoring({});

    await syncServiceChildren(manager, service);

    const lastDelete = Math.max(...remove.mock.invocationCallOrder);
    const firstSave = Math.min(...save.mock.invocationCallOrder);
    const lastFind = Math.max(...find.mock.invocationCallOrder);
    expect(lastFind).toBeLessThan(Math.min(...remove.mock.invocationCallOrder));
    expect(lastDelete).toBeLessThan(firstSave);
    expect(save).toHaveBeenCalledWith(ServiceLegEntity, expect.any(Array));
    expect(save).toHaveBeenCalledWith(ServiceLegResourceRequirementEntity, expect.any(Array));
    expect(save).toHaveBeenCalledWith(ServiceLegResourceRequirementPoolEntity, expect.any(Array));
  });

  it('scopes every read and every delete to the service tenant', async () => {
    const service = leggedService();
    const { manager, find, remove } = managerStoring({
      legs: [{ id: 'removed-leg', legIndex: 3 }],
    });

    await syncServiceChildren(manager, service);

    for (const [, options] of find.mock.calls) {
      expect(options.where).toMatchObject({ tenantId: TENANT });
    }
    for (const [, where] of remove.mock.calls) {
      expect(where).toMatchObject({ tenantId: TENANT });
    }
  });

  it('always clears the class pool and saves no table for an empty service', async () => {
    const service = new ServiceBuilder().withTenantId(TENANT).build();
    const { manager, save, remove } = managerStoring({});

    await syncServiceChildren(manager, service);

    expect(deletedWith(remove, ServiceClassResourcePoolEntity)).toEqual([
      { tenantId: TENANT, serviceId: service.id },
    ]);
    expect(save).not.toHaveBeenCalled();
  });
});
