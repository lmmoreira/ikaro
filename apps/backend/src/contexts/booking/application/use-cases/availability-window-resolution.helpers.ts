import type { BusinessHours } from '../../../../shared/value-objects/business-hours.vo';
import { AvailabilityService } from '../../domain/services/availability.service';
import { assignUnits, haveDisjointCandidates } from '../../domain/resource-assignment-matching';
import { Resource } from '../../domain/resource.aggregate';
import { ResourceOccupiedSlot } from '../../domain/resource-occupied-slot';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { ResourceType } from '../../domain/resource.types';
import { ScheduleClosure } from '../../domain/schedule-closure.aggregate';
import { ScheduleOpening } from '../../domain/schedule-opening.aggregate';
import { ServiceLeg } from '../../domain/service-leg';
import { AvailabilityLine } from './availability-lines.helpers';
import {
  resolveActiveCandidates,
  resolveFixedResourceIds,
  WindowResolutionContext,
} from './availability-window-candidates.helpers';

export interface RequirementWindowCandidate {
  resourceId: string;
  startsAt: Date;
  endsAt: Date; // buffer/turnover already applied where relevant
  // How many distinct candidates from this same requirement must be simultaneously free — every
  // candidate in one RequirementWindowEntry shares its own requirement's value (denormalized here
  // rather than wrapping the array, so existing entry[i]/…map(c => c.resourceId) call sites don't
  // need reshaping). 1 for the ordinary single-resource case.
  requiredQuantity: number;
  // A NONE requirement is bound to its first eligible resources, as in the booking write: in the
  // matching of an overlap group only these candidates can fill it, never another of its pool.
  fixed?: boolean;
}

// One requirement's full candidate set for one specific line/leg — every active resource of the
// requirement's type (or its resourcePoolIds), each with its own concrete window (turnover can
// differ per candidate, so the window itself can differ even within one requirement). Empty means
// this requirement has no free-to-consider candidate at all.
export type RequirementWindowEntry = RequirementWindowCandidate[];

// The entries of one overlap group (TD72): the requirements of one flat line, or of one leg. Every
// window in a group starts at the same instant, so one resource can fill at most one of its units.
export type RequirementWindowGroup = RequirementWindowEntry[];

const DEGENERATE_LOCATION_REQUIREMENT = ResourceRequirement.create({
  type: ResourceType.LOCATION,
  selectionMode: 'NONE',
});

interface LineSpan {
  line: AvailabilityLine;
  lineStart: Date;
  lineEnd: Date;
  isLastLine: boolean;
}

// The sequential cursor (each line starts where the previous one ends) is pure date arithmetic, so
// every line's own window can be computed up front and its resource lookups run concurrently.
function computeLineSpans(candidateStart: Date, lines: AvailabilityLine[]): LineSpan[] {
  let cursor = candidateStart;
  return lines.map((line, index) => {
    const lineStart = cursor;
    const lineEnd = new Date(cursor.getTime() + line.durationMinutes * 60_000);
    cursor = lineEnd;
    return { line, lineStart, lineEnd, isLastLine: index === lines.length - 1 };
  });
}

// Read-path counterpart to resource-occupancy.helpers.ts's resolveBookingLinesResourceCandidates
// — same cursor-based sequential-line / computeLegSpans leg-window math, but returns EVERY active
// candidate per requirement instead of deterministically picking one, so the caller can union
// across pool members (UC-058) rather than committing to a single pick the way the write path
// does. Never throws on a requirement with zero candidates — an empty RequirementWindowEntry is
// handled by the caller's own union/intersect combinators like any other "no match."
export async function resolveAvailabilityRequirementWindows(
  candidateStart: Date,
  lines: AvailabilityLine[],
  ctx: WindowResolutionContext,
): Promise<RequirementWindowGroup[]> {
  const perLine = await Promise.all(
    computeLineSpans(candidateStart, lines).map(({ line, lineStart, lineEnd, isLastLine }) =>
      line.service.legs
        ? resolveLeggedWindows(line, ctx, lineStart)
        : resolveFlatWindows(line, ctx, lineStart, lineEnd, isLastLine),
    ),
  );
  return perLine.flat();
}

async function resolveFlatWindows(
  line: AvailabilityLine,
  ctx: WindowResolutionContext,
  lineStart: Date,
  lineEnd: Date,
  isLastLine: boolean,
): Promise<RequirementWindowGroup[]> {
  const { service } = line;
  const requirements =
    service.resourceRequirements.length > 0
      ? service.resourceRequirements
      : [DEGENERATE_LOCATION_REQUIREMENT];
  // All the requirements of one flat line are one overlap group.
  const group = await Promise.all(
    requirements.map(async (requirement) => {
      const resources = await resolveActiveCandidates(
        requirement,
        ctx,
        line.pins.get(requirement.id),
      );
      const fixedIds = await resolveFixedResourceIds(requirement, resources, ctx);
      return resources.map((resource) => {
        const gap = isLastLine
          ? ctx.availabilityService.effectiveFlatGapMinutes(
              service.effectiveBufferAfterMinutes(ctx.tenantServiceBufferMinutes),
              resource.turnoverMinutes,
            )
          : 0;
        return {
          resourceId: resource.id,
          startsAt: lineStart,
          endsAt: new Date(lineEnd.getTime() + gap * 60_000),
          requiredQuantity: requirement.requiredQuantity,
          fixed: fixedIds.has(resource.id),
        };
      });
    }),
  );
  return [group];
}

// Same shape as resource-occupancy.helpers.ts's resolveLeggedLineCandidates: computeLegSpans's
// turnover param only extends a leg's OWN endsAtWithTurnover, never the next leg's startsAt
// (that's transitionGapAfterMinutes alone, a static per-leg service value) — so spans are computed
// once with zero turnover, then each candidate adds its OWN resource's turnoverMinutes to that raw
// leg end, never a pool-wide max applied uniformly regardless of which candidate ends up free.
const NO_TURNOVER = new Map<number, number>();

interface PerLegCandidates {
  legIndex: number;
  resources: Resource[];
  requiredQuantity: number;
  fixedIds: Set<string>;
}

function resolvePerLegCandidates(
  line: AvailabilityLine,
  legs: ServiceLeg[],
  ctx: WindowResolutionContext,
): Promise<PerLegCandidates[][]> {
  return Promise.all(
    legs.map((leg) =>
      Promise.all(
        leg.resourceRequirements.map(async (requirement) => {
          const resources = await resolveActiveCandidates(
            requirement,
            ctx,
            line.pins.get(requirement.id),
          );
          return {
            legIndex: leg.legIndex,
            resources,
            requiredQuantity: requirement.requiredQuantity,
            fixedIds: await resolveFixedResourceIds(requirement, resources, ctx),
          };
        }),
      ),
    ),
  );
}

// One group per leg: the requirements of a leg all start when the leg does.
async function resolveLeggedWindows(
  line: AvailabilityLine,
  ctx: WindowResolutionContext,
  lineStart: Date,
): Promise<RequirementWindowGroup[]> {
  const legs = line.service.legs!;
  const perLeg = await resolvePerLegCandidates(line, legs, ctx);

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

  return perLeg.map((group) =>
    group.map(({ legIndex, resources, requiredQuantity, fixedIds }) => {
      const span = spanByLegIndex.get(legIndex)!;
      return resources.map((resource) => ({
        resourceId: resource.id,
        startsAt: span.startsAt,
        endsAt: new Date(span.endsAtWithTurnover.getTime() + resource.turnoverMinutes * 60_000),
        requiredQuantity,
        fixed: fixedIds.has(resource.id),
      }));
    }),
  );
}

export interface ResourceAvailabilityContext {
  resource: Resource | null;
  closures: ScheduleClosure[];
  tenantOpening: ScheduleOpening | null;
  resourceOpening: ScheduleOpening | null;
  occupancy: ResourceOccupiedSlot[];
}

export interface ResourceScopedAvailabilityDeps {
  availabilityService: AvailabilityService;
  windowContext: WindowResolutionContext;
  date: string;
  businessHours: BusinessHours;
  loadResourceContext: (resourceId: string) => Promise<ResourceAvailabilityContext>;
}

// One candidate start time's full UC-058 intersect(union(...)) check across every line/leg's
// requirement windows. `contextCache` is owned by the caller and shared across every candidate
// start time in a day's search — each resource's own schedule/occupancy is constant for the
// whole day, so caching bounds I/O by unique resourceIds referenced, not by
// (candidateStarts × entries × candidates). It holds promises so slots evaluated concurrently
// share one in-flight load.
export async function isBookingWindowAvailable(
  deps: ResourceScopedAvailabilityDeps,
  lines: AvailabilityLine[],
  candidateStart: Date,
  contextCache: Map<string, Promise<ResourceAvailabilityContext>>,
): Promise<boolean> {
  const groups = await resolveAvailabilityRequirementWindows(
    candidateStart,
    lines,
    deps.windowContext,
  );
  const satisfied = await Promise.all(
    groups.map((group) => groupSatisfied(deps, group, contextCache)),
  );
  return satisfied.every(Boolean);
}

function loadCachedResourceContext(
  deps: ResourceScopedAvailabilityDeps,
  cache: Map<string, Promise<ResourceAvailabilityContext>>,
  resourceId: string,
): Promise<ResourceAvailabilityContext> {
  let pending = cache.get(resourceId);
  if (!pending) {
    pending = deps.loadResourceContext(resourceId);
    cache.set(resourceId, pending);
  }
  return pending;
}

// A fungible requirement's requiredQuantity > 1 needs that many DISTINCT candidates
// simultaneously free, not just one — the write path resolves exactly requiredQuantity resources
// per requirement (resource-requirement-group.helpers.ts's resolveRequirementGroup), so a read-path
// "available" verdict backed by only one free member would let a customer pick a slot the write
// path then can't actually fulfil.
async function freeCandidateIds(
  deps: ResourceScopedAvailabilityDeps,
  candidates: RequirementWindowEntry,
  cache: Map<string, Promise<ResourceAvailabilityContext>>,
): Promise<string[]> {
  const contexts = await Promise.all(
    candidates.map((candidate) => loadCachedResourceContext(deps, cache, candidate.resourceId)),
  );
  return candidates
    .filter((candidate, index) => {
      const ctx = contexts[index];
      return deps.availabilityService.isWindowFree(
        deps.date,
        deps.businessHours,
        {
          resource: ctx.resource,
          closures: ctx.closures,
          opening: ctx.tenantOpening,
          resourceOpening: ctx.resourceOpening,
        },
        { start: candidate.startsAt, end: candidate.endsAt },
        ctx.occupancy,
      );
    })
    .map((candidate) => candidate.resourceId);
}

// One overlap group is satisfied when every requirement has its quantity of distinct free
// candidates AND no resource is needed by two of them (TD72): with several same-type requirements
// over overlapping pools, "each has one free" is not enough when it is the same one. A group whose
// candidate sets do not intersect keeps the plain per-requirement count (every service with one
// requirement per type, today's behaviour, no assignment work); otherwise the same exact
// assignment the booking write uses decides, so a slot is offered exactly when a booking can fill
// it.
async function groupSatisfied(
  deps: ResourceScopedAvailabilityDeps,
  group: RequirementWindowGroup,
  cache: Map<string, Promise<ResourceAvailabilityContext>>,
): Promise<boolean> {
  if (group.some((entry) => entry.length === 0)) return false;
  const freeIdsByEntry = await Promise.all(
    group.map((entry) => freeCandidateIds(deps, entry, cache)),
  );
  const enough = group.every(
    (entry, index) => freeIdsByEntry[index].length >= entry[0].requiredQuantity,
  );
  if (!enough) return false;
  if (haveDisjointCandidates(group.map((entry) => entry.map((c) => c.resourceId)))) return true;
  const units = group.flatMap((entry, entryIndex) => {
    const fixedIds = entry.filter((candidate) => candidate.fixed).map((c) => c.resourceId);
    return Array.from({ length: entry[0].requiredQuantity }, (_, position) => ({
      key: `${entryIndex}#${position}`,
      // A bound unit has its one resource, free or not: a busy one leaves the unit unfilled.
      candidateIds: fixedIds.length
        ? freeIdsByEntry[entryIndex].filter((id) => id === fixedIds[position])
        : freeIdsByEntry[entryIndex],
    }));
  });
  return assignUnits(units).assigned;
}
