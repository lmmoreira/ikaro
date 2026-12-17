import {
  assignUnits,
  AssignmentUnit,
  haveDisjointCandidates,
} from '../../domain/resource-assignment-matching';
import { BookingServiceResourceTypeUnavailableError } from '../../domain/errors/booking-domain.error';
import { Resource } from '../../domain/resource.aggregate';
import { ResourceRequirement } from '../../domain/resource-requirement';
import {
  findUsableResourceIds,
  GroupRequirementInput,
  GroupWindow,
  loadCandidateResources,
  lookupResource,
  resolveCandidateIds,
  resolveEligibleResources,
} from './resource-requirement-resolution.helpers';
import { ResolutionContext } from './resource-resolution-context.helpers';

// One overlap group (TD72): the requirements of ONE flat line or of ONE leg. Every window in it
// starts at the same instant, so one resource can fill at most one unit of the group and the group
// is an assignment problem. Each requirement is first resolved on its own exactly as before; when
// no resource is a candidate of two requirements the answer is that per-requirement one, unchanged.
// Only when candidate sets intersect (several same-type requirements over overlapping pools) is
// the group solved as a whole (resource-assignment-matching.ts), in two stages so the established
// errors survive: first over resources that are really usable (free for their own effective
// window and open), then, failing that, over every eligible resource so that assertSlotFree and
// the hours check name what is wrong (409 / hours) instead of a misleading "unavailable".
export async function resolveRequirementGroup(
  inputs: GroupRequirementInput[],
  ctx: ResolutionContext,
  window: GroupWindow,
): Promise<Resource[][]> {
  const candidateIdsByRequirement: string[][] = [];
  // Strictly one requirement after another: AUTO_ANY reads workload the previous one never saw.
  for (const { requirement, chosenResourceIds } of inputs) {
    const candidateIds = await resolveCandidateIds(
      requirement,
      ctx,
      chosenResourceIds,
      window.windowStart,
      window.windowEnd,
      window.effectiveGapMinutes,
    );
    if (candidateIds.length < requirement.requiredQuantity) {
      throw new BookingServiceResourceTypeUnavailableError(requirement.type, requirement.label);
    }
    candidateIdsByRequirement.push(candidateIds);
  }

  if (
    inputs.length < 2 ||
    window.windowEnd === null ||
    haveDisjointCandidates(candidateIdsByRequirement)
  ) {
    return Promise.all(
      inputs.map(({ requirement }, index) =>
        Promise.all(
          candidateIdsByRequirement[index]
            .slice(0, requirement.requiredQuantity)
            .map((id) => lookupResource(id, requirement, ctx)),
        ),
      ),
    );
  }
  return resolveGroupByAssignment(inputs, candidateIdsByRequirement, ctx, {
    ...window,
    windowEnd: window.windowEnd,
  });
}

function unitKey(requirementIndex: number, position: number): string {
  return `${requirementIndex}#${position}`;
}

async function resolveGroupByAssignment(
  inputs: GroupRequirementInput[],
  candidateIdsByRequirement: string[][],
  ctx: ResolutionContext,
  window: GroupWindow & { windowEnd: Date },
): Promise<Resource[][]> {
  const picked = await loadPicked(inputs, candidateIdsByRequirement, ctx);
  // A pick and a NONE requirement are fixed: one unit per resource, never moved to another one.
  const preferred = inputs.map((input, index) =>
    picked[index]
      ? picked[index].map((resource) => [resource.id])
      : Array.from(
          { length: input.requirement.requiredQuantity },
          () => candidateIdsByRequirement[index],
        ),
  );

  const byUnitKey = await solveUnits(
    inputs,
    preferred,
    picked,
    candidateIdsByRequirement,
    ctx,
    window,
  );
  return Promise.all(
    inputs.map(({ requirement }, index) =>
      Promise.all(
        preferred[index].map((_, position) =>
          lookupResource(byUnitKey.get(unitKey(index, position))!, requirement, ctx),
        ),
      ),
    ),
  );
}

// The resources fixed before matching, per requirement: a customer's pick, and a NONE requirement's
// deterministic first-eligible resource (null for an automatic requirement, which the matching places).
function loadPicked(
  inputs: GroupRequirementInput[],
  candidateIdsByRequirement: string[][],
  ctx: ResolutionContext,
): Promise<(Resource[] | null)[]> {
  return Promise.all(
    inputs.map(async ({ requirement }, index) =>
      requirement.selectionMode === 'CUSTOMER_CHOICE' || requirement.selectionMode === 'NONE'
        ? Promise.all(
            candidateIdsByRequirement[index]
              .slice(0, requirement.requiredQuantity)
              .map((id) => lookupResource(id, requirement, ctx)),
          )
        : null,
    ),
  );
}

// Stage 1 over the strictly usable candidates; when that is infeasible, stage 2 over every
// eligible resource, so the slot check or the hours gate that follows names the real obstacle.
async function solveUnits(
  inputs: GroupRequirementInput[],
  preferred: string[][][],
  picked: (Resource[] | null)[],
  candidateIdsByRequirement: string[][],
  ctx: ResolutionContext,
  window: GroupWindow & { windowEnd: Date },
): Promise<Map<string, string>> {
  const usable = await findUsableResourceIds(
    await loadCandidateResources(candidateIdsByRequirement.flat(), ctx),
    ctx,
    window,
  );
  let result = assignUnits(toUnits(preferred, (ids) => ids.filter((id) => usable.has(id))));
  if (!result.assigned) {
    const eligible = await Promise.all(
      inputs.map(async ({ requirement }, index) =>
        picked[index] ? [] : orderedEligibleIds(requirement, candidateIdsByRequirement[index], ctx),
      ),
    );
    result = assignUnits(
      toUnits(
        preferred.map((units, index) => (picked[index] ? units : units.map(() => eligible[index]))),
        (ids) => ids,
      ),
    );
  }
  if (!result.assigned) {
    const { requirement } = inputs[Number(result.failedUnitKey.split('#')[0])];
    throw new BookingServiceResourceTypeUnavailableError(requirement.type, requirement.label);
  }
  return result.byUnitKey;
}

function toUnits(preferred: string[][][], narrow: (ids: string[]) => string[]): AssignmentUnit[] {
  return preferred.flatMap((units, requirementIndex) =>
    units.map((ids, position) => ({
      key: unitKey(requirementIndex, position),
      candidateIds: narrow(ids),
    })),
  );
}

// The strict candidates first, in their preference order, then every other eligible resource: the
// second stage prefers what the requirement would have taken but may fall back to any of the pool.
async function orderedEligibleIds(
  requirement: ResourceRequirement,
  preferredIds: string[],
  ctx: ResolutionContext,
): Promise<string[]> {
  const eligible = await resolveEligibleResources(requirement, ctx);
  const rest = eligible.map((resource) => resource.id).filter((id) => !preferredIds.includes(id));
  return [...preferredIds, ...rest];
}
