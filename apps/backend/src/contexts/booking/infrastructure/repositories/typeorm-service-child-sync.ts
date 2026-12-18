import { EntityManager, In } from 'typeorm';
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
import { ServiceChildEntities, toChildEntities } from './typeorm-service-child-entities.mapper';

// Persists a service's requirement, leg and pool rows by diffing on id (TD72), replacing the old
// delete-everything-and-reinsert. A requirement or leg keeps its row, so its id survives an edit.
//
// A row is deleted first when it was removed or when a column of a unique index changed (a leg's
// index): the unique index is not deferrable, so two legs swapping indexes would collide on update.
// A requirement is deleted only when it was removed: its type is no longer a key (migration
// 1748500000056 dropped both type-unique constraints), so a retype is an in-place update that
// keeps the id, and with it whatever points at it (a recurring schedule's pick keeps its
// requirement, TD72 Story 3). A deleted row is inserted again with the same id, and because
// ON DELETE CASCADE removes a leg's requirements and pools with it, everything below a deleted row
// is inserted again too: the full desired state is always saved after the deletes. Pool rows
// (composite primary key, no identity of their own) are replaced for every owner that survives.
//
// Removing a flat requirement that a recurring schedule's pick references is allowed: the foreign
// key from recurring_booking_schedule_resource_assignments.requirement_id is ON DELETE SET NULL,
// and a pick with no requirement is refused on approval, never re-attributed.
export async function syncServiceChildren(manager: EntityManager, service: Service): Promise<void> {
  const desired = toChildEntities(service);
  const stale = await findStaleIds(manager, service, desired);
  await deleteStaleRows(manager, service, desired, stale);
  await saveDesiredRows(manager, desired);
}

interface StaleIds {
  // Rows to delete: a requirement the desired state no longer holds, and a leg that was removed or
  // whose index changed (a stored id the desired state lacks reads as a different key, undefined).
  requirements: string[];
  legs: string[];
  legRequirements: string[];
}

async function findStaleIds(
  manager: EntityManager,
  service: Service,
  desired: ServiceChildEntities,
): Promise<StaleIds> {
  const { tenantId, id: serviceId } = service;
  const [requirements, legs] = await Promise.all([
    manager.find(ServiceResourceRequirementEntity, {
      where: { tenantId, serviceId },
      select: { id: true },
    }),
    manager.find(ServiceLegEntity, {
      where: { tenantId, serviceId },
      select: { id: true, legIndex: true },
    }),
  ]);
  const legRequirements = legs.length
    ? await manager.find(ServiceLegResourceRequirementEntity, {
        where: { tenantId, legId: In(legs.map((leg) => leg.id)) },
        select: { id: true },
      })
    : [];

  const requirementIds = new Set(desired.requirements.map((r) => r.id));
  const legIndexes = new Map(desired.legs.map((l) => [l.id, l.legIndex]));
  const legRequirementIds = new Set(desired.legRequirements.map((r) => r.id));
  return {
    requirements: requirements.filter((row) => !requirementIds.has(row.id)).map((row) => row.id),
    legs: legs.filter((row) => legIndexes.get(row.id) !== row.legIndex).map((row) => row.id),
    legRequirements: legRequirements
      .filter((row) => !legRequirementIds.has(row.id))
      .map((row) => row.id),
  };
}

async function deleteStaleRows(
  manager: EntityManager,
  service: Service,
  desired: ServiceChildEntities,
  stale: StaleIds,
): Promise<void> {
  const { tenantId, id: serviceId } = service;
  await deleteByIds(manager, ServiceResourceRequirementEntity, tenantId, stale.requirements);
  await deleteByIds(manager, ServiceLegEntity, tenantId, stale.legs);
  await deleteByIds(manager, ServiceLegResourceRequirementEntity, tenantId, stale.legRequirements);
  await manager.delete(ServiceClassResourcePoolEntity, { tenantId, serviceId });

  // A surviving owner keeps its row, so cascade does not clear its pool rows: replace them.
  const survivingRequirements = desired.requirements
    .map((row) => row.id)
    .filter((id) => !stale.requirements.includes(id));
  const survivingLegIds = new Set(desired.legs.map((row) => row.id));
  const staleLegs = new Set(stale.legs);
  const survivingLegRequirements = desired.legRequirements
    .filter((row) => survivingLegIds.has(row.legId) && !staleLegs.has(row.legId))
    .map((row) => row.id)
    .filter((id) => !stale.legRequirements.includes(id));
  await deletePoolRows(
    manager,
    ServiceResourceRequirementPoolEntity,
    tenantId,
    survivingRequirements,
  );
  await deletePoolRows(
    manager,
    ServiceLegResourceRequirementPoolEntity,
    tenantId,
    survivingLegRequirements,
  );
}

async function saveDesiredRows(
  manager: EntityManager,
  desired: ServiceChildEntities,
): Promise<void> {
  if (desired.requirements.length) {
    await manager.save(ServiceResourceRequirementEntity, desired.requirements);
  }
  if (desired.requirementPool.length) {
    await manager.save(ServiceResourceRequirementPoolEntity, desired.requirementPool);
  }
  if (desired.legs.length) await manager.save(ServiceLegEntity, desired.legs);
  if (desired.legRequirements.length) {
    await manager.save(ServiceLegResourceRequirementEntity, desired.legRequirements);
  }
  if (desired.legRequirementPool.length) {
    await manager.save(ServiceLegResourceRequirementPoolEntity, desired.legRequirementPool);
  }
  if (desired.classResourcePool.length) {
    await manager.save(ServiceClassResourcePoolEntity, desired.classResourcePool);
  }
}

async function deleteByIds(
  manager: EntityManager,
  entity: new () => { id: string; tenantId: string },
  tenantId: string,
  ids: string[],
): Promise<void> {
  if (ids.length) await manager.delete(entity, { tenantId, id: In(ids) });
}

async function deletePoolRows(
  manager: EntityManager,
  entity: new () => { tenantId: string; requirementId: string },
  tenantId: string,
  requirementIds: string[],
): Promise<void> {
  if (requirementIds.length) {
    await manager.delete(entity, { tenantId, requirementId: In(requirementIds) });
  }
}
