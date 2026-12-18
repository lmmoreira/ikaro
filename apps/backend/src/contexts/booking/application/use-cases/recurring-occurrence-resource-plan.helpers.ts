import { localDayBoundsUTC } from '../../../../shared/utils/calendar-date';
import { mapSequentially } from '../../../../shared/utils/sequential';
import { RecurringScheduleOccurrenceConflict } from '../../domain/errors/recurring-booking-schedule.error';
import { RecurrenceOccurrence } from '../../domain/recurrence-rule.helpers';
import { ResourceRequirementSelectionMode } from '../../domain/resource-requirement';
import { Resource } from '../../domain/resource.aggregate';
import { assignUnits, haveDisjointCandidates } from '../../domain/resource-assignment-matching';
import {
  IResourceOccupancyRepository,
  ResourceOccupancyWindow,
} from '../ports/resource-occupancy-repository.port';

export interface OccurrenceResourcePlanParams {
  tenantId: string;
  timezone: string;
  selectionMode: ResourceRequirementSelectionMode;
  // The resources whose availability decided the occurrences (see resolveConsideredResources).
  resources: Resource[];
  occurrences: RecurrenceOccurrence[];
  // The (resource, occurrence) pairs the whole-term check found unusable — busy from the occupancy
  // query, closed or outside hours from the hours check — so AUTO_ANY never picks one of them.
  unavailableWindows: ResourceOccupancyWindow[];
}

const windowKey = (resourceId: string, startsAt: Date): string =>
  `${resourceId}|${startsAt.getTime()}`;

// The resource every occurrence of a recurring term is assigned to, in occurrence order, for the
// price of at most one extra query however long the term is. It mirrors what resolving each
// occurrence on its own would pick (resolveRequirementResources): a chosen resource
// (CUSTOMER_CHOICE) is the same for every occurrence; AUTO_FUNGIBLE_POOL takes, per occurrence, the
// first resource by resourceId that is open and free at that exact window (a pool has no workload
// balancing); AUTO_ANY takes the least-loaded resource among those open and free at that
// window, resourceId as the stable tie-break, where "load" is the HOLD/COMMITTED occupancy on the
// tenant-local day of the occurrence.
//
// Occurrences fall on different days, so none of them changes another's free set or day load: the
// whole term can be planned from the state before any occurrence is written. That independence is
// what lets materialization insert everything in bulk.
export async function planOccurrenceResources(
  occupancyRepo: IResourceOccupancyRepository,
  params: OccurrenceResourcePlanParams,
): Promise<Resource[]> {
  const { resources, occurrences } = params;
  if (params.selectionMode === 'CUSTOMER_CHOICE' || resources.length <= 1) {
    return occurrences.map(() => resources[0]);
  }

  const unavailable = unavailableKeys(params.unavailableWindows);
  const ranking = await buildRanking(occupancyRepo, params);
  return occurrences.map(({ occurrenceStart }) => {
    const free = ranking.byId.filter(
      (resource) => !unavailable.has(windowKey(resource.id, occurrenceStart)),
    );
    // Falls back to every resource when none is usable, like the one-occurrence resolver: the
    // occupancy insert (and its exclusion constraint) then reports the real conflict.
    return ranking.rank(occurrenceStart, free.length > 0 ? free : ranking.byId)[0];
  });
}

const unavailableKeys = (windows: ResourceOccupancyWindow[]): Set<string> =>
  new Set(windows.map((window) => windowKey(window.resourceId, window.startsAt)));

interface Ranking {
  // The requirement's resources by id, the stable base order.
  byId: Resource[];
  // `candidates` (a subset of byId, in id order) most preferred first for one occurrence:
  // AUTO_FUNGIBLE_POOL takes the lowest id; the others the resource with the fewest HOLD/COMMITTED
  // windows on the occurrence's tenant-local day, the id as the stable tie-break.
  rank: (occurrenceStart: Date, candidates: Resource[]) => Resource[];
}

async function buildRanking(
  occupancyRepo: IResourceOccupancyRepository,
  params: OccurrenceResourcePlanParams,
): Promise<Ranking> {
  const byId = [...params.resources].sort((a, b) => a.id.localeCompare(b.id));
  if (params.selectionMode === 'AUTO_FUNGIBLE_POOL') {
    return { byId, rank: (_, candidates) => candidates };
  }
  const dayLoads = await loadDayWindows(occupancyRepo, params);
  return {
    byId,
    rank: (occurrenceStart, candidates) => {
      const { start, end } = localDayBoundsUTC(occurrenceStart, params.timezone);
      const load = (resource: Resource): number =>
        dayLoads.filter(
          (window) =>
            window.resourceId === resource.id && window.startsAt < end && start < window.endsAt,
        ).length;
      return [...candidates].sort((a, b) => load(a) - load(b) || a.id.localeCompare(b.id));
    },
  };
}

// Per occurrence, the resources of one requirement that are usable then, most preferred first.
// Unlike planOccurrenceResources there is no fallback to an unusable resource: an empty list means
// the requirement cannot be served in that occurrence.
async function rankCandidatesPerOccurrence(
  occupancyRepo: IResourceOccupancyRepository,
  params: BundlePlanParams,
  requirement: BundlePlanParams['requirements'][number],
): Promise<Resource[][]> {
  const unavailable = unavailableKeys(params.unavailableWindows);
  const usable = (occurrenceStart: Date, resources: Resource[]): Resource[] =>
    resources.filter((resource) => !unavailable.has(windowKey(resource.id, occurrenceStart)));
  if (isFixed(requirement)) {
    return params.occurrences.map(({ occurrenceStart }) =>
      usable(occurrenceStart, requirement.resources),
    );
  }
  const ranking = await buildRanking(occupancyRepo, {
    tenantId: params.tenantId,
    timezone: params.timezone,
    selectionMode: requirement.selectionMode,
    resources: requirement.resources,
    occurrences: params.occurrences,
    unavailableWindows: params.unavailableWindows,
  });
  return params.occurrences.map(({ occurrenceStart }) =>
    ranking.rank(occurrenceStart, usable(occurrenceStart, ranking.byId)),
  );
}

export interface BundlePlanParams {
  tenantId: string;
  timezone: string;
  occurrences: RecurrenceOccurrence[];
  // The (resource, occurrence) pairs the whole-term check found unusable, across all requirements.
  unavailableWindows: ResourceOccupancyWindow[];
  // One entry per requirement of the service, in its order.
  requirements: { selectionMode: ResourceRequirementSelectionMode; resources: Resource[] }[];
}

export interface BundlePlan {
  // Per occurrence, one resource per requirement in the service's order. An occurrence listed in
  // `conflicts` has an empty entry: the caller refuses the term before using the plan.
  assignments: Resource[][];
  // The occurrences no assignment of resources to requirements can serve (reason OCCUPIED).
  conflicts: RecurringScheduleOccurrenceConflict[];
}

// planOccurrenceResources() for every requirement of a bundle: one list per occurrence, one
// resource per requirement in the service's order. A resource one requirement takes in an
// occurrence is unavailable to the others in that same occurrence.
//
// Requirements whose candidates never share a resource keep the per-requirement plan (nothing can
// collide). When candidate sets overlap the plan is an exact assignment per occurrence
// (assignUnits, the function a one-off booking and its availability read use too): an occurrence is
// refused only when no assignment exists, never because an early requirement's preferred pick
// starved a later one, so a series is accepted exactly when its occurrences, booked one by one,
// would be. Each requirement keeps its own preference order (a customer's pick; the least-loaded
// resource; the lowest id) and gives way only when it has to. Nothing is written here: the caller
// merges `conflicts` with the hours and occupancy refusals and throws once, before any write.
export async function planBundleOccurrences(
  occupancyRepo: IResourceOccupancyRepository,
  params: BundlePlanParams,
): Promise<BundlePlan> {
  const overlap = !haveDisjointCandidates(
    params.requirements.map(({ resources }) => resources.map((resource) => resource.id)),
  );
  return overlap
    ? planOverlappingBundle(occupancyRepo, params)
    : planDisjointBundle(occupancyRepo, params);
}

// Requirements that share no resource: each is planned on its own, in the service's order.
async function planDisjointBundle(
  occupancyRepo: IResourceOccupancyRepository,
  params: BundlePlanParams,
): Promise<BundlePlan> {
  const perRequirement = await mapSequentially(params.requirements, (requirement) =>
    planOccurrenceResources(occupancyRepo, {
      tenantId: params.tenantId,
      timezone: params.timezone,
      selectionMode: requirement.selectionMode,
      resources: requirement.resources,
      occurrences: params.occurrences,
      unavailableWindows: params.unavailableWindows,
    }),
  );
  return {
    assignments: params.occurrences.map((_, occurrenceIndex) =>
      perRequirement.map((planned) => planned[occurrenceIndex]),
    ),
    conflicts: [],
  };
}

async function planOverlappingBundle(
  occupancyRepo: IResourceOccupancyRepository,
  params: BundlePlanParams,
): Promise<BundlePlan> {
  const ranked = await mapSequentially(params.requirements, (requirement) =>
    rankCandidatesPerOccurrence(occupancyRepo, params, requirement),
  );
  // Requirements with a single possible resource (a customer's pick, a lone location) go first, so
  // they keep their resource whenever it is free: the order never changes whether an assignment
  // exists, only who gets a contested resource.
  const order = params.requirements
    .map((requirement, index) => ({ requirement, index }))
    .sort((a, b) => Number(isFixed(b.requirement)) - Number(isFixed(a.requirement)));
  const conflicts: RecurringScheduleOccurrenceConflict[] = [];
  const assignments = params.occurrences.map(({ occurrenceStart }, occurrenceIndex) => {
    const byId = new Map<string, Resource>();
    const units = order.map(({ index }) => {
      const candidates = ranked[index][occurrenceIndex];
      candidates.forEach((resource) => byId.set(resource.id, resource));
      return { key: String(index), candidateIds: candidates.map((resource) => resource.id) };
    });
    const result = assignUnits(units);
    if (!result.assigned) {
      conflicts.push({ occurrenceStart, reason: 'OCCUPIED' });
      return [];
    }
    return params.requirements.map((_, index) => byId.get(result.byUnitKey.get(String(index))!)!);
  });
  return { assignments, conflicts };
}

const isFixed = (requirement: BundlePlanParams['requirements'][number]): boolean =>
  requirement.selectionMode === 'CUSTOMER_CHOICE' || requirement.resources.length === 1;

// One query for the whole term: every active window of the considered resources between the
// first occurrence's local day start and the last one's local day end.
function loadDayWindows(
  occupancyRepo: IResourceOccupancyRepository,
  params: OccurrenceResourcePlanParams,
): Promise<ResourceOccupancyWindow[]> {
  const starts = params.occurrences.map(({ occurrenceStart }) => occurrenceStart.getTime());
  const from = localDayBoundsUTC(new Date(Math.min(...starts)), params.timezone).start;
  const to = localDayBoundsUTC(new Date(Math.max(...starts)), params.timezone).end;
  return occupancyRepo.findActiveWindows(
    params.tenantId,
    params.resources.map((resource) => resource.id),
    from,
    to,
  );
}
