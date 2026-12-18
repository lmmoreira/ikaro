import { BookingResourceSelectionRequiredError } from '../../domain/errors/booking-service.error';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { Service } from '../../domain/service.aggregate';
import { DEGENERATE_LOCATION_REQUIREMENT } from './resource-occupancy-candidate-builders.helpers';
import { resolveResourceSelections } from './resource-selection-resolution.helpers';

export type RecurringAssignmentPolicy = 'FIXED_ASSIGNMENT' | 'RESOLVE_PER_OCCURRENCE';

// One pick, as the rest of a recurring request handles it: the resource a customer chose for the
// requirement with this id (TD72 Story 3). A request's legacy { resourceType } entry is turned into
// this by resolveRecurringSelections() before anything else sees it.
export interface RecurringResourceSelection {
  requirementId: string;
  resourceId: string;
}

// A pick as it arrives on the wire: by requirement id, or by resource type (the shape that predates
// requirement ids, accepted until TD72 Story 7 removes it).
export type ExternalRecurringSelection =
  | RecurringResourceSelection
  // The wire value (the request schema's string union); a ResourceType member is assignable to it.
  | { resourceType: `${ResourceType}`; resourceId: string };

// A stored assignment row, as far as replaying it is concerned.
export interface StoredRecurringAssignment {
  requirementId: string | null;
  resourceId: string;
}

export interface CustomerChoicePick {
  requirement: ResourceRequirement;
  resourceId: string;
}

// The requirements a recurring schedule is checked and held against, in the service's own order
// (TD49-S03, S00). A service with nothing configured falls back to the tenant's LOCATION exactly as
// a one-off booking does (resource-occupancy-candidate-builders.helpers.ts), so a recurring
// schedule for it holds that same resource. Callers run after assertServiceEligible().
export function effectiveRequirements(service: Service): ResourceRequirement[] {
  return service.resourceRequirements.length > 0
    ? [...service.resourceRequirements]
    : [DEGENERATE_LOCATION_REQUIREMENT];
}

// The policy follows the service, never the request (TD49 Story 0): a schedule stores a resource
// only for a CUSTOMER_CHOICE requirement, so any such requirement makes it FIXED_ASSIGNMENT (a
// mixed bundle included — its automatic requirements are resolved per occurrence); a service with
// none resolves everything per occurrence.
export function deriveAssignmentPolicy(service: Service): RecurringAssignmentPolicy {
  return effectiveRequirements(service).some(
    (requirement) => requirement.selectionMode === 'CUSTOMER_CHOICE',
  )
    ? 'FIXED_ASSIGNMENT'
    : 'RESOLVE_PER_OCCURRENCE';
}

// A request's picks keyed by requirement id, through the resolver every booking write uses
// (resource-selection-resolution.helpers.ts): an id the service does not hold (another tenant's
// included) and a { resourceType } entry that matches several CUSTOMER_CHOICE requirements are a
// 422; a { resourceType } entry that matches none is ignored, as it always was. A recurring
// service is flat, so the legacy entry addresses leg null of the requested service.
export function resolveRecurringSelections(
  service: Service,
  selections: readonly ExternalRecurringSelection[],
): RecurringResourceSelection[] {
  return resolveResourceSelections(
    selections.map((selection) =>
      'requirementId' in selection
        ? selection
        : {
            serviceId: service.id,
            legIndex: null,
            resourceType: selection.resourceType,
            resourceId: selection.resourceId,
          },
    ),
    [service],
    { unmatchedLegacy: 'ignore' },
  );
}

// The picks an approval replays: the stored rows whose requirement the service still declares. A
// row without a requirement id is never matched by type: after the backfill a NULL id means "no
// known requirement" (the requirement was removed, was ambiguous, or the row was written by an
// older revision), and guessing by type could hand a removed requirement's resource to a different
// requirement of the same type. The requirement left without a pick refuses the approval
// (pickCustomerChoices).
export function replayStoredSelections(
  service: Service,
  rows: readonly StoredRecurringAssignment[],
): RecurringResourceSelection[] {
  const declared = new Set(effectiveRequirements(service).map((requirement) => requirement.id));
  return rows.flatMap(({ requirementId, resourceId }) =>
    requirementId !== null && declared.has(requirementId) ? [{ requirementId, resourceId }] : [],
  );
}

// The resource picked for each CUSTOMER_CHOICE requirement, in requirement order. A requirement
// takes the first pick that names it; a pick for any other requirement is ignored, and the same
// resource can never satisfy two requirements (it would be held twice).
export function pickCustomerChoices(
  requirements: ResourceRequirement[],
  selections: readonly RecurringResourceSelection[],
): CustomerChoicePick[] {
  const pickByRequirement = new Map<string, string>();
  for (const { requirementId, resourceId } of selections) {
    if (!pickByRequirement.has(requirementId)) pickByRequirement.set(requirementId, resourceId);
  }
  const taken = new Set<string>();
  return requirements
    .filter((requirement) => requirement.selectionMode === 'CUSTOMER_CHOICE')
    .map((requirement) => {
      const resourceId = pickByRequirement.get(requirement.id);
      if (resourceId === undefined || taken.has(resourceId)) {
        throw new BookingResourceSelectionRequiredError(requirement.type, requirement.label);
      }
      taken.add(resourceId);
      return { requirement, resourceId };
    });
}
