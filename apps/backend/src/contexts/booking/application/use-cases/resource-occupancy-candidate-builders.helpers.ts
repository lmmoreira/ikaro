import { ResourceGap } from '../../domain/resource-gap-source';
import { LegSpan } from '../../domain/services/availability.service';
import { Resource } from '../../domain/resource.aggregate';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { Service } from '../../domain/service.aggregate';
import { ServiceLeg } from '../../domain/service-leg';
import { ResourceOccupancyCandidate } from '../ports/resource-occupancy-repository.port';
import { mapSequentially } from '../../../../shared/utils/sequential';
import { resolveRequirementGroup } from './resource-requirement-group.helpers';
import { consumeSelections, ResolutionContext } from './resource-resolution-context.helpers';

// Split out of resource-occupancy.helpers.ts (docs/CODE_STANDARDS.md's file-length limit) — the
// flat vs. legged candidate-building shapes, both ultimately calling
// resource-requirement-resolution.helpers.ts's resolveRequirementGroup() per overlap group.

interface PerLegResource {
  legIndex: number;
  requirementId: string;
  resource: Resource;
  quantityPosition: number | null;
  selectionMode: ResourceRequirement['selectionMode'];
}

// A service with zero resourceRequirements (every service starts this way — CreateServiceUseCase
// never defaults them; a manager opts in via a separate PATCH) has nothing configured to scope
// by, so it falls back to the tenant's LOCATION resource — same degenerate-service reasoning as
// availability-resource-scope.helpers.ts's isDegenerateService(), applied here on the write path
// so a not-yet-configured service still gets real exclusivity protection instead of none at all.
export const DEGENERATE_LOCATION_REQUIREMENT = ResourceRequirement.create({
  type: ResourceType.LOCATION,
  selectionMode: 'NONE',
});

// The id a candidate records for the requirement it fills (TD72). The degenerate requirement above
// is built once per process with a throwaway id and never reaches the database, so it is recorded
// as null: nothing can point at it across a restart.
export function persistedRequirementId(requirement: ResourceRequirement): string | null {
  return requirement === DEGENERATE_LOCATION_REQUIREMENT ? null : requirement.id;
}

// Each requirement of one overlap group takes its share of the submitted picks, in submission
// order, so two lines of one duplicated service consume the picks one after the other.
function takeSelections(
  requirements: ResourceRequirement[],
  selectionsByKey: Map<string, string[]>,
) {
  return requirements.map((requirement) => ({
    requirement,
    chosenResourceIds: consumeSelections(
      selectionsByKey,
      requirement.id,
      requirement.requiredQuantity,
    ),
  }));
}

export async function resolveFlatLineCandidates(
  service: Service,
  ctx: ResolutionContext,
  lineStart: Date,
  lineEnd: Date,
  isLastLine: boolean,
  selectionsByKey: Map<string, string[]>,
  tenantServiceBufferMinutes: number,
): Promise<ResourceOccupancyCandidate[]> {
  const requirements =
    service.resourceRequirements.length > 0
      ? service.resourceRequirements
      : [DEGENERATE_LOCATION_REQUIREMENT];
  // True bundle per the story's own definition (resourceRequirements.length >= 2, UC-064) — never
  // the degenerate-fallback single-entry array, and never conflated with a requirement's own
  // requiredQuantity (a fungible-pool multi-unit requirement is not a bundle). Drives
  // BookingSlotConflictService's error classification.
  const isBundle = requirements.length > 1;
  // Single source of truth for "this resource's own trailing buffer/turnover gap" — shared by
  // resolveRequirementResources' AUTO_ANY availability pre-filter (which must check each
  // candidate's TRUE effective window, not just the raw one) and the final candidate build below,
  // so the two never compute a different answer for the same resource.
  const gapFor = (resource: Resource): ResourceGap | null =>
    isLastLine
      ? ctx.availabilityService.resolveFlatGap(
          service.effectiveBufferAfterMinutes(tenantServiceBufferMinutes),
          resource.turnoverMinutes,
        )
      : null;
  // The requirements of one line are one overlap group (resolveRequirementGroup): each consumes its
  // share of selectionsByKey, then they are resolved together so one resource never fills two of
  // them. windowEnd is the RAW (pre-gap) line end: the final per-resource gap-adjusted endsAt is
  // computed by buildFlatCandidatesForRequirement below, and the group applies that same gapFor to
  // each candidate's own availability pre-check too.
  const resolved = await resolveRequirementGroup(
    takeSelections(requirements, selectionsByKey),
    ctx,
    {
      windowStart: lineStart,
      windowEnd: lineEnd,
      effectiveGapMinutes: (resource) => gapFor(resource)?.minutes ?? 0,
    },
  );
  return requirements.flatMap((requirement, index) =>
    buildFlatCandidatesForRequirement(resolved[index], requirement, {
      lineStart,
      lineEnd,
      isBundleMember: isBundle,
      gapFor,
    }),
  );
}

interface FlatCandidateBuildContext {
  lineStart: Date;
  lineEnd: Date;
  isBundleMember: boolean;
  gapFor: (resource: Resource) => ResourceGap | null;
}

function buildFlatCandidatesForRequirement(
  resources: Resource[],
  requirement: ResourceRequirement,
  buildCtx: FlatCandidateBuildContext,
): ResourceOccupancyCandidate[] {
  const { lineStart, lineEnd, isBundleMember, gapFor } = buildCtx;
  return resources.map((resource, index) => {
    const gap = gapFor(resource);
    return {
      resourceId: resource.id,
      requirementId: persistedRequirementId(requirement),
      resourceType: resource.type,
      resourceName: resource.name,
      legIndex: null,
      quantityPosition: resources.length > 1 ? index : null,
      startsAt: lineStart,
      endsAt: new Date(lineEnd.getTime() + (gap?.minutes ?? 0) * 60_000),
      gapMinutes: gap?.minutes ?? null,
      gapSource: gap?.source ?? null,
      selectionMode: requirement.selectionMode,
      isBundleMember,
    };
  });
}

// computeLegSpans's turnover param only extends a leg's OWN endsAtWithTurnover — it never affects
// the next leg's startsAt (that's transitionGapAfterMinutes alone, a static per-leg service
// value). So turnover is entirely per-resource and per-leg-sequencing-independent: a leg's raw
// [startsAt, endsAtWithTurnover) span is knowable from the service's own leg definitions alone,
// BEFORE any resource is chosen for it — computeLegSpans is called with zero turnover here for
// exactly that reason, then each candidate adds its OWN resource's turnoverMinutes on top of that
// raw leg end — never a pool-wide max applied uniformly to every candidate regardless of which one
// actually ends up free.
const NO_TURNOVER = new Map<number, number>();

export async function resolveLeggedLineCandidates(
  service: Service,
  ctx: ResolutionContext,
  lineStart: Date,
  selectionsByKey: Map<string, string[]>,
): Promise<ResourceOccupancyCandidate[]> {
  const legs = service.legs!;
  const legSpans = ctx.availabilityService.computeLegSpans(
    lineStart,
    legs.map((leg) => ({
      legIndex: leg.legIndex,
      durationMinutes: leg.durationMinutes,
      transitionGapAfterMinutes: leg.transitionGapAfterMinutes,
    })),
    NO_TURNOVER,
  );
  const spanByLegIndex = new Map(legSpans.map((span) => [span.legIndex, span]));
  const perLeg = await resolvePerLegResources(legs, ctx, selectionsByKey, spanByLegIndex);

  return perLeg.map((leg) => toLeggedCandidate(leg, spanByLegIndex.get(leg.legIndex)!));
}

function toLeggedCandidate(
  { legIndex, requirementId, resource, quantityPosition, selectionMode }: PerLegResource,
  span: LegSpan,
): ResourceOccupancyCandidate {
  return {
    resourceId: resource.id,
    requirementId,
    resourceType: resource.type,
    resourceName: resource.name,
    legIndex,
    quantityPosition,
    startsAt: span.startsAt,
    endsAt: new Date(span.endsAtWithTurnover.getTime() + resource.turnoverMinutes * 60_000),
    // A legged line's trailing gap is the resource's turnover alone (computeLegSpans takes the
    // transition gap between legs separately), so its only possible origin is the resource.
    gapMinutes: resource.turnoverMinutes > 0 ? resource.turnoverMinutes : null,
    gapSource: resource.turnoverMinutes > 0 ? 'RESOURCE_TURNOVER' : null,
    selectionMode,
    // A legged candidate is classified via its own non-null legIndex, never isBundleMember —
    // see BookingSlotConflictService's classifier.
    isBundleMember: false,
  };
}

async function resolvePerLegResources(
  legs: ServiceLeg[],
  ctx: ResolutionContext,
  selectionsByKey: Map<string, string[]>,
  spanByLegIndex: Map<number, LegSpan>,
): Promise<PerLegResource[]> {
  // Legs strictly in order, each leg's requirements as one overlap group (resolveRequirementGroup):
  // every one of them starts when the leg does, so a resource fills at most one of them.
  const perLeg = await mapSequentially(legs, async (leg) => {
    const span = spanByLegIndex.get(leg.legIndex)!;
    const inputs = takeSelections(leg.resourceRequirements, selectionsByKey);
    // windowEnd is this leg's own raw (pre-resource-turnover) span end, known upfront from
    // computeLegSpans above — a leg's baseline window never depended on which resource gets
    // chosen (only its OWN trailing turnover extension does, added via the gap callback), so
    // AUTO_ANY legged requirements get the identical exact-window availability pre-filter flat
    // requirements already get, rather than opting out of it.
    const resolved = await resolveRequirementGroup(inputs, ctx, {
      windowStart: span.startsAt,
      windowEnd: span.endsAtWithTurnover,
      effectiveGapMinutes: (resource) => resource.turnoverMinutes,
    });
    return leg.resourceRequirements.flatMap((requirement, index) =>
      resolved[index].map((resource, position) => ({
        legIndex: leg.legIndex,
        requirementId: requirement.id,
        resource,
        quantityPosition: resolved[index].length > 1 ? position : null,
        selectionMode: requirement.selectionMode,
      })),
    );
  });
  return perLeg.flat();
}
