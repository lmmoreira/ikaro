import { BookingResourceRequirementUnknownError } from '../../domain/errors/booking-service.error';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { Service } from '../../domain/service.aggregate';
import { ResourceSelectionInput } from './resource-occupancy.types';

// A pick as it arrives on the wire (TD72): the requirement it fills and the chosen resource.
export type ExternalResourceSelection = ResourceSelectionInput;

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

// The one place a request's picks are checked against the services it asks about. An id that belongs
// to no requirement of a requested service is a 422 (it also covers another tenant's id: those
// services are never in the map). An entry that names an automatic requirement is kept and unused.
export function resolveResourceSelections(
  selections: readonly ExternalResourceSelection[] | undefined,
  services: Iterable<Service>,
): ResourceSelectionInput[] {
  if (!selections?.length) return [];
  const knownIds = new Set(
    [...services].flatMap((service) =>
      locateRequirements(service).map((located) => located.requirement.id),
    ),
  );
  return selections.map((selection) => {
    if (!knownIds.has(selection.requirementId)) {
      throw new BookingResourceRequirementUnknownError('unknown');
    }
    return { requirementId: selection.requirementId, resourceId: selection.resourceId };
  });
}

export function resolveWriteSelections(
  selections: readonly ExternalResourceSelection[] | undefined,
  serviceMap: Map<string, Service>,
): ResourceSelectionInput[] {
  return resolveResourceSelections(selections, serviceMap.values());
}
