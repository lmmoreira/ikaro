import { ClassResourceSlot } from './class-resource-slot';
import {
  BookingServiceResourceTypeUnavailableError,
  ClassResourceSlotBookingModelMismatchError,
  ClassResourceSlotDuplicateTypeError,
  ClassResourceSlotResourceNotActiveError,
  ResourceRequirementInvalidError,
  ResourceRequirementSetInvalidError,
} from './errors/booking-domain.error';
import { assignUnits } from './resource-assignment-matching';
import { ResourceRequirement } from './resource-requirement';
import { ResourceType } from './resource.types';

// Canonical home for this type — service.types.ts imports it from here (not the other way
// around) so this file, service.types.ts, and service.aggregate.ts form a one-directional import
// chain with no cycle.
export type ServiceBookingModel = 'APPOINTMENT' | 'SESSION';

// classResourceSlots can only ever be supplied where bookingModel itself is set (Service.create()
// or Service.changeBookingModel()) — there is no separate slot-management endpoint in this
// milestone — so an APPOINTMENT service silently discarding a supplied classResourceSlots would
// surprise a caller who mistakenly sent it.
//
// requireForSession defaults to true (Service.changeBookingModel()'s own behavior, UC-056 A1's
// existing-bookings path is unaffected either way): a service already taking bookings that
// converts to SESSION mid-life must declare its resource pool in the same request, or it would
// otherwise go straight from bookable to permanently un-configurable with no UI to fix it.
// Service.create() passes false — per the validated prototype (02-service-create.html) and
// UC-056 step 3, a brand-new SESSION service is deliberately creatable with an empty pool; actual
// resource-pool + schedule configuration is a Cluster 4/M24 Turmas-module capability, not this
// milestone's.
export function assertClassResourceSlotsMatchBookingModel(
  bookingModel: ServiceBookingModel,
  classResourceSlots: ClassResourceSlot[],
  requireForSession = true,
): void {
  if (requireForSession && bookingModel === 'SESSION' && classResourceSlots.length === 0) {
    throw new ClassResourceSlotBookingModelMismatchError('required-for-session');
  }
  if (bookingModel !== 'SESSION' && classResourceSlots.length > 0) {
    throw new ClassResourceSlotBookingModelMismatchError('not-allowed-for-appointment');
  }
}

// Resolved by the caller (IResourceRepository.findByTenant) — every active resource id per
// requested type, so the aggregate can validate both "does this type have any active resource"
// (UC-050 A1/UC-051) and "is this specific resourcePoolIds entry an active resource of the
// matching type" (docs/DOMAIN_MODEL.md's "subset of active resources" definition) without
// touching a repository itself.
export type ActiveResourceIdsByType = ReadonlyMap<ResourceType, ReadonlySet<string>>;

// A service or leg may hold several requirements of one type (TD72). These limits keep the exact
// matching of their units (resource-assignment-matching.ts) cheap: at most 8 units to assign.
export const MAX_REQUIREMENTS_PER_TYPE = 4;
export const MAX_REQUIREMENT_UNITS = 8;

// Shared by Service.setResourceRequirements() (flat) and Service.setLegs() (once per leg's own
// nested requirements). `fieldPrefix` is the path of the list in the request body, so a rejected
// row can be named (`resourceRequirements`, or `legs.<legIndex>.resourceRequirements`); the list
// is in request order here (reconcileRequirements() keeps it).
export function assertResourceRequirementsAvailable(
  requirements: ResourceRequirement[],
  activeResourceIdsByType: ActiveResourceIdsByType,
  fieldPrefix = 'resourceRequirements',
): void {
  assertRequirementSetShape(requirements, fieldPrefix);
  for (const requirement of requirements) {
    assertRequirementAvailable(requirement, activeResourceIdsByType);
  }
  assertCombinedDemandSatisfiable(requirements, activeResourceIdsByType, fieldPrefix);
}

// The request positions of each type, in request order.
function groupIndexesByType(requirements: ResourceRequirement[]): Map<ResourceType, number[]> {
  const indexesByType = new Map<ResourceType, number[]>();
  requirements.forEach((requirement, index) => {
    indexesByType.set(requirement.type, [...(indexesByType.get(requirement.type) ?? []), index]);
  });
  return indexesByType;
}

function rowField(fieldPrefix: string, index: number, property: string): string {
  return `${fieldPrefix}.${index}.${property}`;
}

// The rules that need no resource lookup: how many, which type may repeat, and how a repeated
// type tells its requirements apart.
function assertRequirementSetShape(requirements: ResourceRequirement[], fieldPrefix: string): void {
  const indexesByType = groupIndexesByType(requirements);
  let units = 0;
  requirements.forEach((requirement, index) => {
    units += requirement.requiredQuantity;
    if (units > MAX_REQUIREMENT_UNITS) {
      throw new ResourceRequirementSetInvalidError(
        'too-many-units',
        rowField(fieldPrefix, index, 'requiredQuantity'),
      );
    }
  });
  for (const [type, indexes] of indexesByType) {
    if (indexes.length > MAX_REQUIREMENTS_PER_TYPE) {
      throw new ResourceRequirementSetInvalidError(
        'too-many-per-type',
        rowField(fieldPrefix, indexes[MAX_REQUIREMENTS_PER_TYPE], 'type'),
      );
    }
    if (indexes.length < 2) continue;
    if (type === ResourceType.LOCATION) {
      throw new ResourceRequirementSetInvalidError(
        'location-not-repeatable',
        rowField(fieldPrefix, indexes[1], 'type'),
      );
    }
    assertLabelsTellRequirementsApart(requirements, indexes, fieldPrefix);
  }
}

function assertLabelsTellRequirementsApart(
  requirements: ResourceRequirement[],
  indexes: number[],
  fieldPrefix: string,
): void {
  const seen = new Set<string>();
  for (const index of indexes) {
    const label = requirements[index].label;
    if (label === null) {
      throw new ResourceRequirementSetInvalidError(
        'label-required',
        rowField(fieldPrefix, index, 'label'),
      );
    }
    const key = label.toLowerCase();
    if (seen.has(key)) {
      throw new ResourceRequirementSetInvalidError(
        'duplicate-label',
        rowField(fieldPrefix, index, 'label'),
      );
    }
    seen.add(key);
  }
}

// Each requirement was checked alone above, but requirements of one type draw on the same
// resources and one resource fills only one of them: {r1}, {r1}, {r2, r3} has as many candidates
// as units yet cannot be filled. The same exact assignment the booking engine uses decides it, so
// a set that saves here is one a booking can be placed on. Types never share resources.
function assertCombinedDemandSatisfiable(
  requirements: ResourceRequirement[],
  activeResourceIdsByType: ActiveResourceIdsByType,
  fieldPrefix: string,
): void {
  for (const [type, indexes] of groupIndexesByType(requirements)) {
    if (indexes.length < 2) continue;
    const activeIds = [...(activeResourceIdsByType.get(type) ?? [])];
    const units = indexes.flatMap((index) => {
      const requirement = requirements[index];
      const poolIds = requirement.resourcePoolIds ?? [];
      const candidateIds = poolIds.length > 0 ? poolIds : activeIds;
      return Array.from({ length: requirement.requiredQuantity }, (_, position) => ({
        key: `${index}:${position}`,
        candidateIds,
      }));
    });
    const result = assignUnits(units);
    if (!result.assigned) {
      const failedIndex = Number(result.failedUnitKey.split(':')[0]);
      throw new ResourceRequirementSetInvalidError(
        'combined-demand-unsatisfiable',
        rowField(fieldPrefix, failedIndex, 'requiredQuantity'),
      );
    }
  }
}

function assertRequirementAvailable(
  requirement: ResourceRequirement,
  activeResourceIdsByType: ActiveResourceIdsByType,
): void {
  const activeIds = activeResourceIdsByType.get(requirement.type);
  if (!activeIds || activeIds.size === 0) {
    throw new BookingServiceResourceTypeUnavailableError(requirement.type);
  }
  const poolIds = requirement.resourcePoolIds ?? [];
  for (const poolId of poolIds) {
    if (!activeIds.has(poolId)) {
      throw new ResourceRequirementInvalidError('pool-id-not-active');
    }
  }
  // requiredQuantity is how many DISTINCT candidates one booking needs simultaneously
  // (docs/BUSINESS_LOGIC_REFERENCE.md), so a requirement asking for more than its candidate set
  // can hold is unsatisfiable — availability would silently show no slots and every booking would
  // fail at occupancy resolution. Candidates are the explicit pool when non-empty, otherwise every
  // active resource of the type (an empty array means "unset", same as the resolution helpers).
  const candidateCount = poolIds.length > 0 ? new Set(poolIds).size : activeIds.size;
  if (requirement.requiredQuantity > candidateCount) {
    throw new ResourceRequirementInvalidError('quantity-exceeds-candidates');
  }
}

// Same shape of check as assertResourceRequirementsAvailable() above, applied to a SESSION
// service's classResourceSlots (UC-056 step 3: "same eligibility checklist as UC-050's flat
// case") — service_class_resource_pool has no separate "slot" identity, so an inactive/wrong-
// tenant eligibleResourceIds entry would otherwise either persist silently or hit the table's
// composite FK as an unhandled error.
export function assertClassResourceSlotsAvailable(
  slots: ClassResourceSlot[],
  activeResourceIdsByType: ActiveResourceIdsByType,
): void {
  const slotTypes = slots.map((s) => s.type);
  if (new Set(slotTypes).size !== slotTypes.length) {
    throw new ClassResourceSlotDuplicateTypeError();
  }
  for (const slot of slots) {
    const activeIds = activeResourceIdsByType.get(slot.type);
    if (!activeIds || activeIds.size === 0) {
      throw new BookingServiceResourceTypeUnavailableError(slot.type);
    }
    for (const resourceId of slot.eligibleResourceIds) {
      if (!activeIds.has(resourceId)) {
        throw new ClassResourceSlotResourceNotActiveError();
      }
    }
  }
}
