import {
  BookingResourceRequirementUnknownError,
  BookingServiceResourceTypeUnavailableError,
} from '../../domain/errors/booking-service.error';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { Service } from '../../domain/service.aggregate';
import { ResourceSelectionInput } from './resource-occupancy.types';

// A pick as it arrives on the wire (TD72): by requirement id (the current shape), or by
// { serviceId, legIndex, resourceType } (the legacy shape, accepted until Story 7 removes it).
export type ExternalResourceSelection =
  | { requirementId: string; resourceId: string }
  | {
      serviceId: string;
      legIndex?: number | null;
      resourceType: string;
      resourceId: string;
    };

export interface LocatedRequirement {
  legIndex: number | null;
  requirement: ResourceRequirement;
}

// Every requirement a service holds: its flat requirements, or the requirements of each leg.
export function locateRequirements(service: Service): LocatedRequirement[] {
  if (service.legs) {
    return service.legs.flatMap((leg) =>
      leg.resourceRequirements.map((requirement) => ({ legIndex: leg.legIndex, requirement })),
    );
  }
  return service.resourceRequirements.map((requirement) => ({ legIndex: null, requirement }));
}

export type UnmatchedLegacyPick = 'ignore' | 'reject';

// The one place a request's picks become requirement-keyed ResourceSelectionInputs.
//
// - An id that belongs to no requirement of a requested service is a 422 (it also covers another
//   tenant's id: those services are never in the map).
// - A legacy pick resolves among the CUSTOMER_CHOICE requirements of its service and leg with that
//   type; more than one is ambiguous and a 422. When none matches, a booking write ignores the
//   entry (as it always did, its replay of stored assignments depends on that) and an availability
//   read rejects it (`unmatchedLegacy: 'reject'`), because a silently ignored pick would show the
//   customer availability for a resource they never constrained.
export function resolveResourceSelections(
  selections: readonly ExternalResourceSelection[] | undefined,
  services: Iterable<Service>,
  options: { unmatchedLegacy: UnmatchedLegacyPick },
): ResourceSelectionInput[] {
  if (!selections?.length) return [];
  const serviceList = [...services];
  const knownIds = new Set(
    serviceList.flatMap((service) => locateRequirements(service).map((l) => l.requirement.id)),
  );
  return selections.flatMap((selection) => {
    if ('requirementId' in selection) {
      if (!knownIds.has(selection.requirementId)) {
        throw new BookingResourceRequirementUnknownError('unknown');
      }
      return [{ requirementId: selection.requirementId, resourceId: selection.resourceId }];
    }
    const requirementId = resolveLegacyPick(selection, serviceList, options);
    return requirementId ? [{ requirementId, resourceId: selection.resourceId }] : [];
  });
}

function resolveLegacyPick(
  selection: Extract<ExternalResourceSelection, { serviceId: string }>,
  services: Service[],
  options: { unmatchedLegacy: UnmatchedLegacyPick },
): string | null {
  const legIndex = selection.legIndex ?? null;
  const service = services.find((candidate) => candidate.id === selection.serviceId);
  const matches = service
    ? locateRequirements(service).filter(
        (located) =>
          located.legIndex === legIndex &&
          located.requirement.type === selection.resourceType &&
          located.requirement.selectionMode === 'CUSTOMER_CHOICE',
      )
    : [];
  if (matches.length > 1) throw new BookingResourceRequirementUnknownError('ambiguous');
  if (matches.length === 1) return matches[0].requirement.id;
  if (options.unmatchedLegacy === 'reject') {
    throw new BookingServiceResourceTypeUnavailableError(selection.resourceType);
  }
  return null;
}

// A booking write: a legacy pick that matches no CUSTOMER_CHOICE requirement is ignored, as it has
// always been (a reschedule and an approval replay every stored assignment, whatever its mode).
export function resolveWriteSelections(
  selections: readonly ExternalResourceSelection[] | undefined,
  serviceMap: Map<string, Service>,
): ResourceSelectionInput[] {
  return resolveResourceSelections(selections, serviceMap.values(), { unmatchedLegacy: 'ignore' });
}
