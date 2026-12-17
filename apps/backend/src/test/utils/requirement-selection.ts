import { ResourceType } from '../../contexts/booking/domain/resource.types';
import { Service } from '../../contexts/booking/domain/service.aggregate';
import { ResourceSelectionInput } from '../../contexts/booking/application/use-cases/resource-occupancy.types';

// The id of the one requirement of `type` a test service holds (flat, or on the given leg). Tests
// that built a { serviceId, legIndex, resourceType } pick before TD72 identify the requirement
// through this instead; a service holding several of one type names them itself.
export function requirementIdOf(
  service: Service,
  resourceType: ResourceType,
  legIndex: number | null = null,
): string {
  const requirements =
    legIndex === null
      ? service.resourceRequirements
      : (service.legs?.find((leg) => leg.legIndex === legIndex)?.resourceRequirements ?? []);
  const matches = requirements.filter((requirement) => requirement.type === resourceType);
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly one ${resourceType} requirement on leg ${legIndex}, found ${matches.length}`,
    );
  }
  return matches[0].id;
}

export function selectionFor(
  service: Service,
  resourceType: ResourceType,
  resourceId: string,
  legIndex: number | null = null,
): ResourceSelectionInput {
  return { requirementId: requirementIdOf(service, resourceType, legIndex), resourceId };
}
