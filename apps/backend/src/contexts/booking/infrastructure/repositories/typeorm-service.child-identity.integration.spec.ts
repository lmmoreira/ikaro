// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ResourceEntityBuilder, ServiceBuilder } from '../../../../test/builders/booking/index';
import { InMemoryTenantSettingsPort } from '../../../../test/infrastructure/in-memory-tenant-settings.port';
import { createBookingIntegrationApp } from '../../../../test/utils/booking-integration-app';
import { ClassResourceSlot } from '../../domain/class-resource-slot';
import { ResourceRequirementInvalidError } from '../../domain/errors/booking-service.error';
import { ResourceType } from '../../domain/resource.types';
import { Service } from '../../domain/service.aggregate';
import { ResourceEntity } from '../entities/resource.entity';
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
import { ServiceEntity } from '../entities/service.entity';
import { TypeOrmServiceRepository } from './typeorm-service.repository';

// TD72 Story 0: a requirement and a leg keep their ids across saves (diff on id, real Postgres).
// Pool rows first, then the rows they hang off, so no foreign key blocks a delete.
const CHILD_ENTITIES_DELETE_ORDER = [
  ServiceResourceRequirementPoolEntity,
  ServiceLegResourceRequirementPoolEntity,
  ServiceClassResourcePoolEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegEntity,
  ServiceResourceRequirementEntity,
];

describe('TypeOrmServiceRepository child identity (integration)', () => {
  const TENANT_A = '00000000-0000-7000-8000-0000000072a0';
  const TENANT_B = '00000000-0000-7000-8000-0000000072b0';
  let app: INestApplication;
  let dataSource: DataSource;
  let repo: TypeOrmServiceRepository;

  // Both tenants are fixed ids shared with every other spec of the run, so setup and teardown
  // remove everything this spec seeds, services before resources (the pool rows reference both).
  async function cleanFixtures(): Promise<void> {
    for (const tenantId of [TENANT_A, TENANT_B]) {
      for (const entity of CHILD_ENTITIES_DELETE_ORDER) {
        await dataSource.getRepository(entity).delete({ tenantId });
      }
      await dataSource.getRepository(ServiceEntity).delete({ tenantId });
      await dataSource.getRepository(ResourceEntity).delete({ tenantId });
    }
  }

  beforeAll(async () => {
    ({ app, ds: dataSource } = await createBookingIntegrationApp());
    repo = new TypeOrmServiceRepository(
      dataSource.getRepository(ServiceEntity),
      new InMemoryTenantSettingsPort(),
    );
    await cleanFixtures();
  });

  afterAll(async () => {
    try {
      await cleanFixtures();
    } finally {
      await app.close();
    }
  });

  const active = (...types: ResourceType[]) =>
    new Map(types.map((type) => [type, new Set(['seed'])] as const));

  async function seedRoom(tenantId: string): Promise<ResourceEntity> {
    return dataSource
      .getRepository(ResourceEntity)
      .save(new ResourceEntityBuilder().withTenantId(tenantId).withType(ResourceType.ROOM).build());
  }

  async function reload(service: Service): Promise<Service> {
    return (await repo.findById(service.id, service.tenantId))!;
  }

  async function savedFlatService(tenantId: string): Promise<Service> {
    const service = new ServiceBuilder().withTenantId(tenantId).build();
    service.setResourceRequirements(
      [
        { type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY', label: 'Camera' },
        { type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
      ],
      active(ResourceType.EQUIPMENT, ResourceType.STAFF),
    );
    await repo.save(service);
    return reload(service);
  }

  it('keeps requirement ids, labels and order when the same service is saved twice', async () => {
    const first = await savedFlatService(TENANT_A);
    const ids = first.resourceRequirements.map((r) => r.id);

    first.setResourceRequirements(
      first.resourceRequirements.map((r) => ({ ...r.toJSON() })),
      active(ResourceType.EQUIPMENT, ResourceType.STAFF),
    );
    await repo.save(first);
    const second = await reload(first);

    expect(second.resourceRequirements.map((r) => r.id)).toEqual(ids);
    expect(second.resourceRequirements.map((r) => r.type)).toEqual([
      ResourceType.EQUIPMENT,
      ResourceType.STAFF,
    ]);
    expect(second.resourceRequirements[0].label).toBe('Camera');
  });

  it('keeps ids and the stored label for a legacy request that sends no ids and no label', async () => {
    const stored = await savedFlatService(TENANT_A);
    const ids = stored.resourceRequirements.map((r) => r.id);

    stored.setResourceRequirements(
      [
        { type: ResourceType.EQUIPMENT, selectionMode: 'CUSTOMER_CHOICE' },
        { type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
      ],
      active(ResourceType.EQUIPMENT, ResourceType.STAFF),
    );
    await repo.save(stored);
    const reloaded = await reload(stored);

    expect(reloaded.resourceRequirements.map((r) => r.id)).toEqual(ids);
    expect(reloaded.resourceRequirements[0].selectionMode).toBe('CUSTOMER_CHOICE');
    expect(reloaded.resourceRequirements[0].label).toBe('Camera');
  });

  it('swaps the types of two requirements sent by id without hitting the unique index', async () => {
    const stored = await savedFlatService(TENANT_A);
    const [equipment, staff] = stored.resourceRequirements;

    stored.setResourceRequirements(
      [
        { id: equipment.id, type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
        { id: staff.id, type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' },
      ],
      active(ResourceType.EQUIPMENT, ResourceType.STAFF),
    );
    await repo.save(stored);
    const reloaded = await reload(stored);

    expect(reloaded.resourceRequirements.map((r) => [r.id, r.type])).toEqual([
      [equipment.id, ResourceType.STAFF],
      [staff.id, ResourceType.EQUIPMENT],
    ]);
  });

  it('keeps the id and the other rows of a requirement whose type changes (a schedule pick points at it)', async () => {
    const stored = await savedFlatService(TENANT_A);
    const [equipment, staff] = stored.resourceRequirements;

    stored.setResourceRequirements(
      [
        { id: equipment.id, type: ResourceType.ROOM, selectionMode: 'AUTO_ANY', label: 'Camera' },
        { id: staff.id, type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
      ],
      active(ResourceType.ROOM, ResourceType.STAFF),
    );
    await repo.save(stored);
    const reloaded = await reload(stored);

    expect(reloaded.resourceRequirements.map((r) => [r.id, r.type, r.label])).toEqual([
      [equipment.id, ResourceType.ROOM, 'Camera'],
      [staff.id, ResourceType.STAFF, null],
    ]);
  });

  it('keeps the id of a leg requirement whose type changes, with its pool rows', async () => {
    const room = await seedRoom(TENANT_A);
    const equipment = await dataSource
      .getRepository(ResourceEntity)
      .save(
        new ResourceEntityBuilder().withTenantId(TENANT_A).withType(ResourceType.EQUIPMENT).build(),
      );
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    const active = new Map([
      [ResourceType.ROOM, new Set([room.id])],
      [ResourceType.EQUIPMENT, new Set([equipment.id])],
    ]);
    const roomRequirement = {
      type: ResourceType.ROOM,
      selectionMode: 'CUSTOMER_CHOICE' as const,
      resourcePoolIds: [room.id],
    };
    const legs = (first: Parameters<Service['setLegs']>[0][number]['resourceRequirements']) => [
      { legIndex: 0, name: 'Etapa 0', durationMinutes: 20, resourceRequirements: first },
      {
        legIndex: 1,
        name: 'Etapa 1',
        durationMinutes: 20,
        resourceRequirements: [roomRequirement],
      },
    ];
    service.setLegs(legs([roomRequirement]), active);
    await repo.save(service);
    const stored = await reload(service);
    const [firstLeg, secondLeg] = stored.legs!;
    const [requirement] = firstLeg.resourceRequirements;

    stored.setLegs(
      legs([
        {
          id: requirement.id,
          type: ResourceType.EQUIPMENT,
          selectionMode: 'CUSTOMER_CHOICE',
          resourcePoolIds: [equipment.id],
        },
      ]).map((leg, index) => ({
        ...leg,
        id: [firstLeg.id, secondLeg.id][index],
        resourceRequirements:
          index === 1
            ? [{ ...roomRequirement, id: secondLeg.resourceRequirements[0].id }]
            : leg.resourceRequirements,
      })),
      active,
    );
    await repo.save(stored);
    const reloaded = await reload(stored);

    expect(
      reloaded.legs![0].resourceRequirements.map((r) => [r.id, r.type, r.resourcePoolIds]),
    ).toEqual([[requirement.id, ResourceType.EQUIPMENT, [equipment.id]]]);
    expect(reloaded.legs![1].resourceRequirements.map((r) => r.id)).toEqual([
      secondLeg.resourceRequirements[0].id,
    ]);
  });

  it("swaps two legs' indexes by id and keeps every nested requirement and pool row", async () => {
    const [roomA, roomB] = [await seedRoom(TENANT_A), await seedRoom(TENANT_A)];
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    const roomLeg = (legIndex: number, poolId: string) => ({
      legIndex,
      name: `Etapa ${legIndex}`,
      durationMinutes: 20,
      resourceRequirements: [
        {
          type: ResourceType.ROOM,
          selectionMode: 'CUSTOMER_CHOICE' as const,
          resourcePoolIds: [poolId],
        },
      ],
    });
    const roomsActive = new Map([[ResourceType.ROOM, new Set([roomA.id, roomB.id])]]);
    service.setLegs([roomLeg(0, roomA.id), roomLeg(1, roomB.id)], roomsActive);
    await repo.save(service);
    const stored = await reload(service);
    const [legZero, legOne] = stored.legs!;
    const nestedIds = stored.legs!.map((leg) => leg.resourceRequirements[0].id);

    stored.setLegs(
      [
        { ...roomLeg(1, roomA.id), id: legZero.id },
        { ...roomLeg(0, roomB.id), id: legOne.id },
      ],
      roomsActive,
    );
    await repo.save(stored);
    const reloaded = await reload(stored);

    expect(reloaded.legs!.map((leg) => leg.id)).toEqual([legOne.id, legZero.id]);
    expect(reloaded.legs!.map((leg) => leg.resourceRequirements[0].id)).toEqual([
      nestedIds[1],
      nestedIds[0],
    ]);
    expect(reloaded.legs!.map((leg) => leg.resourceRequirements[0].resourcePoolIds)).toEqual([
      [roomB.id],
      [roomA.id],
    ]);
  });

  it('keeps leg ids for a legacy request that sends no ids', async () => {
    const room = await seedRoom(TENANT_A);
    const roomsActive = new Map([[ResourceType.ROOM, new Set([room.id])]]);
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    const draft = (legIndex: number) => ({
      legIndex,
      name: `Etapa ${legIndex}`,
      durationMinutes: 20,
      resourceRequirements: [{ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' as const }],
    });
    service.setLegs([draft(0), draft(1)], roomsActive);
    await repo.save(service);
    const stored = await reload(service);
    const legIds = stored.legs!.map((leg) => leg.id);

    stored.setLegs([draft(0), draft(1)], roomsActive);
    await repo.save(stored);

    expect((await reload(stored)).legs!.map((leg) => leg.id)).toEqual(legIds);
  });

  it('removes the old shape when a flat service becomes legged', async () => {
    const room = await seedRoom(TENANT_A);
    const stored = await savedFlatService(TENANT_A);
    const draft = (legIndex: number) => ({
      legIndex,
      name: `Etapa ${legIndex}`,
      durationMinutes: 20,
      resourceRequirements: [{ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' as const }],
    });

    stored.setLegs([draft(0), draft(1)], new Map([[ResourceType.ROOM, new Set([room.id])]]));
    await repo.save(stored);
    const reloaded = await reload(stored);

    expect(reloaded.resourceRequirements).toEqual([]);
    expect(reloaded.legs).toHaveLength(2);
  });

  it("never accepts another tenant's requirement id and leaves that row untouched", async () => {
    const tenantAService = await savedFlatService(TENANT_A);
    const foreignId = tenantAService.resourceRequirements[0].id;
    const tenantBService = new ServiceBuilder().withTenantId(TENANT_B).build();

    expect(() =>
      tenantBService.setResourceRequirements(
        [{ id: foreignId, type: ResourceType.STAFF, selectionMode: 'AUTO_ANY', label: 'Hijacked' }],
        active(ResourceType.STAFF),
      ),
    ).toThrow(ResourceRequirementInvalidError);

    const unchanged = await reload(tenantAService);
    expect(unchanged.resourceRequirements[0].id).toBe(foreignId);
    expect(unchanged.resourceRequirements[0].label).toBe('Camera');
  });

  it('rejects an id owned by another service of the same tenant', async () => {
    const other = await savedFlatService(TENANT_A);
    const mine = await savedFlatService(TENANT_A);

    expect(() =>
      mine.setResourceRequirements(
        [
          {
            id: other.resourceRequirements[0].id,
            type: ResourceType.EQUIPMENT,
            selectionMode: 'AUTO_ANY',
          },
        ],
        active(ResourceType.EQUIPMENT),
      ),
    ).toThrow(ResourceRequirementInvalidError);
  });

  it('keeps the pool rows of a flat requirement that survives an unrelated edit', async () => {
    const room = await seedRoom(TENANT_A);
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    const roomsActive = new Map([[ResourceType.ROOM, new Set([room.id])]]);
    service.setResourceRequirements(
      [{ type: ResourceType.ROOM, selectionMode: 'CUSTOMER_CHOICE', resourcePoolIds: [room.id] }],
      roomsActive,
    );
    await repo.save(service);
    const stored = await reload(service);

    stored.setResourceRequirements(
      [{ type: ResourceType.ROOM, selectionMode: 'CUSTOMER_CHOICE', resourcePoolIds: [room.id] }],
      roomsActive,
    );
    await repo.save(stored);

    const reloaded = await reload(stored);
    expect(reloaded.resourceRequirements[0].id).toBe(stored.resourceRequirements[0].id);
    expect(reloaded.resourceRequirements[0].resourcePoolIds).toEqual([room.id]);
  });

  it('can turn a legged service back into a flat one without leaving legs behind', async () => {
    const room = await seedRoom(TENANT_A);
    const roomsActive = new Map([[ResourceType.ROOM, new Set([room.id])]]);
    const draft = (legIndex: number) => ({
      legIndex,
      name: `Etapa ${legIndex}`,
      durationMinutes: 20,
      resourceRequirements: [{ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' as const }],
    });
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    service.setLegs([draft(0), draft(1)], roomsActive);
    await repo.save(service);
    const legged = await reload(service);

    legged.changeBookingModel(
      'SESSION',
      false,
      [ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: [room.id] })],
      roomsActive,
    );
    await repo.save(legged);
    legged.changeBookingModel('APPOINTMENT', false);
    await repo.save(legged);

    const flat = await reload(legged);
    expect(flat.legs).toBeNull();
    expect(flat.resourceRequirements).toEqual([]);
  });

  it('reads requirements back in the saved order, not in type or id order', async () => {
    const active = new Map([
      [ResourceType.EQUIPMENT, new Set(['equipment-1'])],
      [ResourceType.STAFF, new Set(['staff-1'])],
    ]);
    const service = new ServiceBuilder().withTenantId(TENANT_A).build();
    service.setResourceRequirements(
      [
        { type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' },
        { type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
      ],
      active,
    );
    await repo.save(service);
    const stored = await reload(service);
    expect(stored.resourceRequirements.map((r) => r.type)).toEqual([
      ResourceType.EQUIPMENT,
      ResourceType.STAFF,
    ]);

    const [equipment, staff] = stored.resourceRequirements;
    stored.setResourceRequirements(
      [
        { id: staff.id, type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
        { id: equipment.id, type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' },
      ],
      active,
    );
    await repo.save(stored);

    const reordered = await reload(stored);
    expect(reordered.resourceRequirements.map((r) => r.id)).toEqual([staff.id, equipment.id]);
  });
});
