import type { AvailabilitySelection } from '@/features/platform/hotsite/api/schedule';
import type {
  HotsiteServiceResourceOptionsRequirement,
  RequirementResourceSelectionItem,
  ResourceType,
} from '@ikaro/types';

type Requirement = HotsiteServiceResourceOptionsRequirement;

// A pick names the requirement it fills (its id) and the resource chosen for it. The service, leg,
// type and position of a pick are read from the requirement, never stored on the pick.
export type ResourcePick = RequirementResourceSelectionItem;

export type { AvailabilitySelection } from '@/features/platform/hotsite/api/schedule';

const TYPE_ORDER: readonly ResourceType[] = ['STAFF', 'ROOM', 'EQUIPMENT', 'LOCATION'];

/** Requirements of one picker unit: a flat service or bundle, or one leg of a journey. */
export function isSameUnit(
  a: Pick<Requirement, 'serviceId' | 'legIndex'>,
  b: Pick<Requirement, 'serviceId' | 'legIndex'>,
): boolean {
  return a.serviceId === b.serviceId && (a.legIndex ?? null) === (b.legIndex ?? null);
}

export function findPick(
  picks: readonly ResourcePick[],
  requirement: Pick<Requirement, 'requirementId'>,
): string | undefined {
  return picks.find((pick) => pick.requirementId === requirement.requirementId)?.resourceId;
}

export function isRequirementPicked(
  picks: readonly ResourcePick[],
  requirement: Pick<Requirement, 'requirementId'>,
): boolean {
  return findPick(picks, requirement) !== undefined;
}

/**
 * Picks `resourceId` for `requirement`. A resource fills one requirement of a picker unit (the
 * backend's overlap group), so choosing one that a sibling section holds takes it from that
 * section, which is then left unpicked.
 */
export function setPick(
  picks: readonly ResourcePick[],
  requirement: Requirement,
  resourceId: string,
  requirements: readonly Requirement[],
): ResourcePick[] {
  const unitIds = new Set(
    requirements.filter((other) => isSameUnit(other, requirement)).map((o) => o.requirementId),
  );
  return [
    ...picks.filter(
      (pick) =>
        pick.requirementId !== requirement.requirementId &&
        !(unitIds.has(pick.requirementId) && pick.resourceId === resourceId),
    ),
    { requirementId: requirement.requirementId, resourceId },
  ];
}

/** The other requirement of the same picker unit that currently holds `resourceId`, if any. */
export function holderOf(
  picks: readonly ResourcePick[],
  requirement: Requirement,
  resourceId: string,
  requirements: readonly Requirement[],
): Requirement | undefined {
  return requirements.find(
    (other) =>
      other.requirementId !== requirement.requirementId &&
      isSameUnit(other, requirement) &&
      findPick(picks, other) === resourceId,
  );
}

/**
 * Requirements in display and submission order: the services' order, then the leg, then the type
 * rank, then the position the options response gave them.
 */
export function orderRequirements(
  requirements: readonly Requirement[],
  serviceIds: readonly string[],
): Requirement[] {
  return requirements
    .map((requirement, position) => ({ requirement, position }))
    .filter(({ requirement }) => serviceIds.includes(requirement.serviceId))
    .sort(
      (a, b) =>
        serviceIds.indexOf(a.requirement.serviceId) - serviceIds.indexOf(b.requirement.serviceId) ||
        (a.requirement.legIndex ?? -1) - (b.requirement.legIndex ?? -1) ||
        TYPE_ORDER.indexOf(a.requirement.resourceType) -
          TYPE_ORDER.indexOf(b.requirement.resourceType) ||
        a.position - b.position,
    )
    .map(({ requirement }) => requirement);
}

/** The picks in `orderRequirements` order — the order the booking is sent in. */
export function orderPicks(
  picks: readonly ResourcePick[],
  requirements: readonly Requirement[],
  serviceIds: readonly string[],
): ResourcePick[] {
  return orderRequirements(requirements, serviceIds).flatMap((requirement) => {
    const resourceId = findPick(picks, requirement);
    return resourceId === undefined
      ? []
      : [{ requirementId: requirement.requirementId, resourceId }];
  });
}

/** Keeps the picks whose requirement still exists and still offers the chosen resource. */
export function removeInvalidPicks(
  picks: readonly ResourcePick[],
  requirements: readonly Requirement[],
): ResourcePick[] {
  return picks.filter((pick) => {
    const requirement = requirements.find((entry) => entry.requirementId === pick.requirementId);
    return requirement?.options.some((option) => option.resourceId === pick.resourceId) === true;
  });
}

/** The requirements of the picks that no longer name a valid option, for the "choose again" mark. */
export function requirementsNeedingPick(
  picks: readonly ResourcePick[],
  requirements: readonly Requirement[],
): Requirement[] {
  const valid = removeInvalidPicks(picks, requirements);
  return requirements.filter((requirement) => !isRequirementPicked(valid, requirement));
}

/** The availability query's picks: each pick with the service its requirement belongs to. */
export function toAvailabilitySelections(
  picks: readonly ResourcePick[],
  requirements: readonly Requirement[],
): AvailabilitySelection[] {
  return picks.flatMap((pick) => {
    const requirement = requirements.find((entry) => entry.requirementId === pick.requirementId);
    return requirement ? [{ ...pick, serviceId: requirement.serviceId }] : [];
  });
}
