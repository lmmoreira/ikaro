import { localDayBoundsUTC } from '../../../../shared/utils/calendar-date';
import {
  BookingResourceSelectionRequiredError,
  BookingServiceResourceTypeUnavailableError,
} from '../../domain/errors/booking-domain.error';
import { Resource } from '../../domain/resource.aggregate';
import { ResourceRequirement } from '../../domain/resource-requirement';
import { gateVerdict } from './booking-hours-gate.helpers';
import { ResolutionContext } from './resource-resolution-context.helpers';
import { filterByResourcePool, isInResourcePool } from './resource-pool.helpers';

// Split out of resource-occupancy.helpers.ts (docs/CODE_STANDARDS.md's file-length limit) — the
// selectionMode-aware algorithm for turning one ResourceRequirement + its caller-supplied
// resourceSelections entry (if any) into concrete Resource(s), shared by both the flat and legged
// candidate builders in resource-occupancy-candidate-builders.helpers.ts.

// windowEnd is the requirement's own raw (pre-resource-turnover) window end — a flat line's
// lineEnd, or a legged requirement's own leg span end from computeLegSpans (known upfront from the
// service's static leg definitions alone, independent of which resource ultimately gets chosen —
// see resource-occupancy-candidate-builders.helpers.ts's resolveLeggedLineCandidates). Only null
// for callers with no meaningful window at all. effectiveGapMinutes computes each CANDIDATE's own
// trailing buffer/turnover gap given its resolved Resource — the same math
// buildFlatCandidatesForRequirement/resolveLeggedLineCandidates use to build the final persisted
// endsAt, needed here too so the pre-filter checks each candidate against its own true effective
// window, not just the raw one (a resource busy only during its own trailing gap must still be
// excluded — UC-063's "assigns whichever eligible staff member is free" means truly free, not
// free-until-the-buffer-starts).
export async function resolveRequirementResources(
  requirement: ResourceRequirement,
  ctx: ResolutionContext,
  chosenResourceIds: string[],
  windowStart: Date,
  windowEnd: Date | null,
  effectiveGapMinutes: (resource: Resource) => number = () => 0,
): Promise<Resource[]> {
  const candidateIds = await resolveCandidateIds(
    requirement,
    ctx,
    chosenResourceIds,
    windowStart,
    windowEnd,
    effectiveGapMinutes,
  );
  if (candidateIds.length < requirement.requiredQuantity) {
    throw new BookingServiceResourceTypeUnavailableError(requirement.type, requirement.label);
  }
  return Promise.all(
    candidateIds
      .slice(0, requirement.requiredQuantity)
      .map((id) => lookupResource(id, requirement, ctx)),
  );
}

export interface GroupRequirementInput {
  requirement: ResourceRequirement;
  // The resources the customer picked for this requirement, in the order they were submitted.
  chosenResourceIds: string[];
}

export interface GroupWindow {
  windowStart: Date;
  windowEnd: Date | null;
  effectiveGapMinutes: (resource: Resource) => number;
}

export async function loadCandidateResources(
  ids: string[],
  ctx: ResolutionContext,
): Promise<Resource[]> {
  const found = await Promise.all([...new Set(ids)].map((id) => fetchResourceCached(id, ctx)));
  return found.filter((resource): resource is Resource => resource !== null);
}

// Truly usable for the group's window: open (hours gate) and with no conflicting HOLD/COMMITTED row
// for the candidate's own effective window (raw window plus its own trailing gap). Unlike
// preferFreeResources there is no fallback to busy candidates: this is the edge set of the
// assignment, not a preference.
export async function findUsableResourceIds(
  resources: Resource[],
  ctx: ResolutionContext,
  window: GroupWindow & { windowEnd: Date },
): Promise<Set<string>> {
  const windowOf = candidateWindow(window);
  const open = ctx.hoursGate
    ? resources.filter(
        (resource) => gateVerdict(ctx.hoursGate!, resource, windowOf(resource)) === 'FREE',
      )
    : resources;
  const conflicting = new Set(
    await ctx.occupancyRepo.findConflictingResourceIds(
      ctx.tenantId,
      open.map((resource) => ({
        resourceId: resource.id,
        startsAt: window.windowStart,
        endsAt: windowOf(resource).end,
      })),
      ctx.excludeBookingLineIds,
    ),
  );
  return new Set(open.filter((resource) => !conflicting.has(resource.id)).map((r) => r.id));
}

function candidateWindow(window: GroupWindow & { windowEnd: Date }) {
  return (resource: Resource): { start: Date; end: Date } => ({
    start: window.windowStart,
    end: new Date(window.windowEnd.getTime() + window.effectiveGapMinutes(resource) * 60_000),
  });
}

// selectionMode-aware since M23-S01 (UC-061/062/063): CUSTOMER_CHOICE uses the caller-supplied
// resourceSelections entry; AUTO_ANY narrows to candidates actually free for the exact requested
// window (when known) before sorting by least already-locked workload on the tenant-local day,
// resourceId as stable secondary sort (UC-063 A1 — the tie-break only applies "among candidates
// already free for the chosen slot," not as a substitute for checking availability at all);
// AUTO_FUNGIBLE_POOL (UC-062) narrows the same way but takes the free units in resourceId
// order — a pool of interchangeable units has no workload balancing, and the customer never sees
// which one was taken; NONE keeps the original deterministic first-eligible pick.
export async function resolveCandidateIds(
  requirement: ResourceRequirement,
  ctx: ResolutionContext,
  chosenResourceIds: string[],
  windowStart: Date,
  windowEnd: Date | null,
  effectiveGapMinutes: (resource: Resource) => number,
): Promise<string[]> {
  if (requirement.selectionMode === 'CUSTOMER_CHOICE') {
    return resolveCustomerChoiceCandidateIds(requirement, chosenResourceIds);
  }
  const eligible = await resolveEligibleResources(requirement, ctx);
  if (
    requirement.selectionMode === 'AUTO_ANY' ||
    requirement.selectionMode === 'AUTO_FUNGIBLE_POOL'
  ) {
    const free = await preferFreeResources(
      eligible,
      ctx,
      windowStart,
      windowEnd,
      effectiveGapMinutes,
      requirement.requiredQuantity,
    );
    return requirement.selectionMode === 'AUTO_ANY'
      ? sortResourcesByLeastWorkload(free, ctx, windowStart)
      : sortResourcesById(free);
  }
  return eligible.map((resource) => resource.id);
}

// Narrows to the subset of resources with no conflicting HOLD/COMMITTED row for each candidate's
// own true effective window (raw window + that resource's own trailing buffer/turnover gap, via
// effectiveGapMinutes), before the workload sort ever runs — otherwise a lower-workload-but-busy
// candidate could be preferred over a higher-workload-but-free one, and the booking would fail
// with a 409 even though a genuinely free resource existed (UC-063's main flow: "assigns whichever
// eligible staff member is free"; UC-065's chained itinerary needs the identical treatment per
// leg). windowEnd === null or a single candidate skips the filter entirely — see
// resolveRequirementResources' own doc comment for why null still occurs for some callers. Falls
// back to the full resource list when fewer than requiredQuantity of them are free (none at all,
// or a multi-unit requirement with only some units left) — a shortened list would fail the
// caller's length check with a "type unavailable" 422 instead of the 409 assertSlotFree gives, so
// the caller's requiredQuantity/assertSlotFree checks still run and produce the correct
// "unavailable" error, rather than this function returning a short list and misreporting via a
// wrong error path. Takes already-
// resolved Resource objects (from resolveEligibleResources) rather than bare ids — no per-candidate
// findById() here.
async function preferFreeResources(
  resources: Resource[],
  ctx: ResolutionContext,
  windowStart: Date,
  windowEnd: Date | null,
  effectiveGapMinutes: (resource: Resource) => number,
  requiredQuantity: number,
): Promise<Resource[]> {
  if (windowEnd === null || resources.length <= 1) return resources;
  const windowOf = candidateWindow({ windowStart, windowEnd, effectiveGapMinutes });
  // A resource that is closed or outside its hours is as unavailable as a busy one. When
  // fewer than requiredQuantity are open, the unfiltered list falls through to the verification
  // that names the hours reason.
  const gate = ctx.hoursGate;
  const open = gate
    ? resources.filter((resource) => gateVerdict(gate, resource, windowOf(resource)) === 'FREE')
    : resources;
  const considered = open.length >= requiredQuantity ? open : resources;
  const conflicting = new Set(
    await ctx.occupancyRepo.findConflictingResourceIds(
      ctx.tenantId,
      considered.map((resource) => ({
        resourceId: resource.id,
        startsAt: windowStart,
        endsAt: windowOf(resource).end,
      })),
      ctx.excludeBookingLineIds,
    ),
  );
  const free = considered.filter((resource) => !conflicting.has(resource.id));
  return free.length >= requiredQuantity ? free : considered;
}

// requiredQuantity > 1 combined with CUSTOMER_CHOICE has no named UC example (the "several
// distinct units, customer picks each" shape isn't part of UC-061/064/065's main flows) — this
// still handles it correctly (one resourceSelections entry per unit, same key repeated), it's
// just untested product territory today. Deduplicated first
// — the same resourceId submitted twice must not be able to satisfy a requiredQuantity of 2; that
// would silently try to lock one physical resource as two distinct units.
function resolveCustomerChoiceCandidateIds(
  requirement: ResourceRequirement,
  chosenResourceIds: string[],
): string[] {
  const distinct = [...new Set(chosenResourceIds)];
  if (distinct.length < requirement.requiredQuantity) {
    throw new BookingResourceSelectionRequiredError(requirement.type, requirement.label);
  }
  return distinct;
}

// Loads the tenant's full active set of this requirement's type in ONE query, at most once per
// type per resolution call — cached on ctx.activeResourcesByType so a multi-line booking whose
// lines share a service (and therefore a requirement type) doesn't re-query per line. This also
// avoids an N-candidate findById() loop later (preferFreeResources/lookupResource reuse these same
// objects via ctx.resourceCache, populated below) and, for a resourcePoolIds-restricted
// requirement, lets the configured pool be filtered down to resources that are still active: a
// pool is a fixed, curated list of ids that can drift out of date (a member deactivated since
// configuration), and returning it unfiltered let a since-deactivated pool member reach the
// workload sort, win the tie-break over a genuinely eligible one, and then fail the whole
// requirement at the final lookupResource() check even though an active, free member existed.
export async function resolveEligibleResources(
  requirement: ResourceRequirement,
  ctx: ResolutionContext,
): Promise<Resource[]> {
  const cached = ctx.activeResourcesByType.get(requirement.type);
  const activeOfType =
    cached ??
    (await ctx.resourceRepo.findByTenant(ctx.tenantId, {
      type: requirement.type,
      isActive: true,
    }));
  if (!cached) {
    ctx.activeResourcesByType.set(requirement.type, activeOfType);
    for (const resource of activeOfType) {
      ctx.resourceCache.set(resource.id, resource);
    }
  }
  if (requirement.resourcePoolIds?.length) {
    return filterByResourcePool(activeOfType, requirement.resourcePoolIds);
  }
  if (activeOfType.length === 0) {
    throw new BookingServiceResourceTypeUnavailableError(requirement.type, requirement.label);
  }
  return activeOfType;
}

function sortResourcesById(resources: Resource[]): string[] {
  return resources.map((r) => r.id).sort((a, b) => a.localeCompare(b));
}

// UC-063 A1 — "least already-locked workload on the tenant-local day, resourceId as stable
// tie-breaker." Uses the line's own lineStart (not a per-leg sub-window, which isn't known yet at
// resolution time — computeLegSpans runs after resources are chosen) as "the day"; a booking
// spanning local midnight is an edge case this approximation doesn't need to solve precisely.
async function sortResourcesByLeastWorkload(
  resources: Resource[],
  ctx: ResolutionContext,
  windowStart: Date,
): Promise<string[]> {
  if (resources.length <= 1) return resources.map((r) => r.id);
  const { start, end } = localDayBoundsUTC(windowStart, ctx.timezone);
  const workload = await ctx.occupancyRepo.countActiveByResource(
    ctx.tenantId,
    resources.map((r) => r.id),
    start,
    end,
    ctx.excludeBookingLineIds,
  );
  return [...resources]
    .sort((a, b) => {
      const diff = (workload.get(a.id) ?? 0) - (workload.get(b.id) ?? 0);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    })
    .map((r) => r.id);
}

async function fetchResourceCached(id: string, ctx: ResolutionContext): Promise<Resource | null> {
  const cached = ctx.resourceCache.get(id);
  if (cached) return cached;
  const found = await ctx.resourceRepo.findById(id, ctx.tenantId);
  if (found) ctx.resourceCache.set(id, found);
  return found;
}

export async function lookupResource(
  id: string,
  requirement: ResourceRequirement,
  ctx: ResolutionContext,
): Promise<Resource> {
  // The resource fetch itself is cached (fetchResourceCached), but eligibility is always
  // re-validated per call — resourcePoolIds is a per-requirement restriction, not a per-resource
  // fact, so a resource cached as valid for one (unrestricted) requirement must not short-circuit
  // past a DIFFERENT requirement's pool restriction that excludes it. Matters now that
  // CUSTOMER_CHOICE can feed the same physical resource id through more than one requirement in a
  // single resolution call (M23-S01) — the pre-M23 cache-and-return-early shape didn't need this
  // since every candidate id it ever saw was already sourced from resolveEligibleResources's own
  // pool-correct output.
  const found = await fetchResourceCached(id, ctx);
  // isInResourcePool owns the "[] is unrestricted, not restricted-to-nothing" rule.
  if (
    !found?.isActive ||
    found.type !== requirement.type ||
    !isInResourcePool(requirement.resourcePoolIds, id)
  ) {
    throw new BookingServiceResourceTypeUnavailableError(requirement.type, requirement.label);
  }
  return found;
}
