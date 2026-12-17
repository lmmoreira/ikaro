import { BookingLineForResolution, ResourceSelectionInput } from './resource-occupancy.types';
import { ResolvedLineCandidates } from '../helpers/resolved-line-candidates.types';
import { BookingServiceNotInTenantError } from '../../domain/errors/booking-domain.error';
import { AvailabilityService } from '../../domain/services/availability.service';
import { ResourceType } from '../../domain/resource.types';
import { Service } from '../../domain/service.aggregate';
import {
  IResourceOccupancyRepository,
  ResourceOccupancyCandidate,
} from '../ports/resource-occupancy-repository.port';
import { IResourceRepository } from '../ports/resource-repository.port';
import { isDegenerateService } from './availability-resource-scope.helpers';
import {
  resolveFlatLineCandidates,
  resolveLeggedLineCandidates,
} from './resource-occupancy-candidate-builders.helpers';
import {
  assertCandidatesWithinHours,
  HoursSource,
  loadHoursGate,
} from './booking-hours-gate.helpers';
import { lockCandidateResources } from './resource-candidate-locking.helpers';
import { ResolutionContext, ResolutionSnapshot } from './resource-resolution-context.helpers';
import { locateRequirements } from './resource-selection-resolution.helpers';

function buildSelectionsByKey(selections: ResourceSelectionInput[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const selection of selections) {
    const existing = map.get(selection.requirementId);
    if (existing) existing.push(selection.resourceId);
    else map.set(selection.requirementId, [selection.resourceId]);
  }
  return map;
}

// Bundled to stay under SonarCloud's max-parameters threshold (S107) —
// same shape every caller already builds from its own constructor-injected fields (mirrors
// PersistRequestedBookingDeps/Params in booking-request.helpers.ts).
export interface ResolveBookingLinesResourceCandidatesParams {
  resourceRepo: IResourceRepository;
  availabilityService: AvailabilityService;
  occupancyRepo: IResourceOccupancyRepository;
  tenantId: string;
  scheduledAt: Date;
  timezone: string;
  tenantServiceBufferMinutes: number;
  lines: BookingLineForResolution[];
  serviceMap: Map<string, Service>;
  resourceSelections?: ResourceSelectionInput[];
  // Locks resources inside the caller's transaction (BookingSlotConflictService.lockResources).
  // Required, so a caller cannot forget it and silently lose the ordering of automatic selection.
  lockResources: (resourceIds: string[]) => Promise<void>;
  // Resources the booking occupies before a reschedule or an approval moves it (M23-S48).
  alsoLockResourceIds?: readonly string[];
  // What an earlier lock step already read; the resolution starts from it instead of reading again.
  resolutionSnapshot?: ResolutionSnapshot;
  // Closures, openings and the tenant's hours. When set, an automatic pick prefers a resource
  // that is open and every chosen candidate must be open over its own window; when unset the
  // resolution is exactly what it was before.
  hoursSource?: HoursSource;
}

// Resolves every booking line's service resourceRequirements/legs into concrete
// ResourceOccupancyCandidate rows (docs/DATABASE_SCHEMA.md § booking_line_resource_assignments
// / resource_occupancy), one per (line, leg?, requirement, quantity unit).
//
// selectionMode-aware since M23-S01 (UC-061/062/063) — the actual per-requirement algorithm lives
// in resource-requirement-resolution.helpers.ts's resolveRequirementGroup() (resource-requirement-group.helpers.ts); this function is
// just the per-line orchestrator.
//
// Multiple lines are sequential and back-to-back within the booking's own combined window,
// matching today's Booking.totalDurationMins model (byte-identical for the degenerate case) — the
// UC-059 buffer/turnover gap is applied once, at the very end of the LAST line only, never
// between two lines of the same booking.
export async function resolveBookingLinesResourceCandidates(
  params: ResolveBookingLinesResourceCandidatesParams,
): Promise<Map<string, ResolvedLineCandidates>> {
  const { scheduledAt, lines, serviceMap, resourceSelections = [] } = params;
  const ctx = buildResolutionContext(params);
  await lockWithContext(params, ctx);
  await attachHoursGate(params, ctx);
  const selectionsByKey = buildSelectionsByKey(resourceSelections);
  const result = new Map<string, ResolvedLineCandidates>();
  let cursor = scheduledAt;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const service = serviceMap.get(line.serviceId);
    if (!service) throw new BookingServiceNotInTenantError(line.serviceId);
    const lineEnd = new Date(cursor.getTime() + line.durationMinsAtBooking * 60_000);

    const candidates = await resolveOneLineCandidates(
      service,
      ctx,
      cursor,
      lineEnd,
      i === lines.length - 1,
      selectionsByKey,
      params.tenantServiceBufferMinutes,
    );

    result.set(line.lineId, { candidates, isDegenerate: isDegenerateService(service) });
    cursor = lineEnd;
  }

  if (ctx.hoursGate) {
    assertCandidatesWithinHours(
      ctx.hoursGate,
      [...result.values()].flatMap((line) => line.candidates),
      ctx.resourceCache,
    );
  }
  return result;
}

// Loaded after the lock step, which has cached every resource an automatic requirement can land
// on; the customer's own picks are added by id. One batched read per table, whatever the number of
// lines or resources.
async function attachHoursGate(
  params: ResolveBookingLinesResourceCandidatesParams,
  ctx: ResolutionContext,
): Promise<void> {
  if (!params.hoursSource) return;
  const resourceIds = new Set([
    ...ctx.resourceCache.keys(),
    ...(params.resourceSelections ?? []).map((selection) => selection.resourceId),
  ]);
  ctx.hoursGate = await loadHoursGate({
    source: params.hoursSource,
    availabilityService: params.availabilityService,
    tenantId: params.tenantId,
    resourceIds: [...resourceIds],
    scheduledAt: params.scheduledAt,
    totalDurationMinutes: params.lines.reduce((sum, line) => sum + line.durationMinsAtBooking, 0),
  });
}

// Only the lock step of the resolution above: every resource the lines can land on, in one call.
// The worklist's reschedule runs it before it takes the entry row lock (docs/LOCK_CATALOG.md
// § 2); the resolution that follows asks for the same ids again, which a transaction already holds.
export async function lockBookingLinesResourceCandidates(
  params: ResolveBookingLinesResourceCandidatesParams,
): Promise<ResolutionSnapshot> {
  const ctx = buildResolutionContext(params);
  await lockWithContext(params, ctx);
  return { resourceCache: ctx.resourceCache, activeResourcesByType: ctx.activeResourcesByType };
}

function lockWithContext(
  params: ResolveBookingLinesResourceCandidatesParams,
  ctx: ResolutionContext,
): Promise<void> {
  return lockCandidateResources({
    lines: params.lines,
    serviceMap: params.serviceMap,
    resourceSelections: params.resourceSelections ?? [],
    ctx,
    lockResources: params.lockResources,
    alsoLockResourceIds: params.alsoLockResourceIds,
  });
}

function buildResolutionContext(
  params: ResolveBookingLinesResourceCandidatesParams,
): ResolutionContext {
  return {
    resourceRepo: params.resourceRepo,
    availabilityService: params.availabilityService,
    occupancyRepo: params.occupancyRepo,
    tenantId: params.tenantId,
    timezone: params.timezone,
    resourceCache: params.resolutionSnapshot?.resourceCache ?? new Map(),
    activeResourcesByType: params.resolutionSnapshot?.activeResourcesByType ?? new Map(),
    // These lines' own pre-existing occupancy (if any — empty at creation, real at
    // approve/reschedule re-resolution) must never count as AUTO_ANY workload against itself.
    excludeBookingLineIds: params.lines.map((line) => line.lineId),
  };
}

async function resolveOneLineCandidates(
  service: Service,
  ctx: ResolutionContext,
  lineStart: Date,
  lineEnd: Date,
  isLastLine: boolean,
  selectionsByKey: Map<string, string[]>,
  tenantServiceBufferMinutes: number,
): Promise<ResourceOccupancyCandidate[]> {
  return service.legs
    ? resolveLeggedLineCandidates(service, ctx, lineStart, selectionsByKey)
    : resolveFlatLineCandidates(
        service,
        ctx,
        lineStart,
        lineEnd,
        isLastLine,
        selectionsByKey,
        tenantServiceBufferMinutes,
      );
}

// Replays a booking's already-persisted resource choice(s) into resourceSelections shape, for
// approve-booking/reschedule-booking's "re-resolve fresh every time" design (story-discovery,
// M23-S01) — there's no HTTP request to re-derive a CUSTOMER_CHOICE pick from at approval/
// reschedule time, so the immutable booking_line_resource_assignments record is the only source
// of truth for "which resource the customer actually picked." Every assignment is replayed
// regardless of its own requirement's selectionMode — an entry that doesn't match a
// CUSTOMER_CHOICE requirement is simply unused by resolveCandidateIds, never an error.
export async function deriveResourceSelectionsFromAssignments(
  occupancyRepo: IResourceOccupancyRepository,
  tenantId: string,
  lines: { lineId: string; serviceId: string }[],
  serviceMap: Map<string, Service>,
): Promise<ResourceSelectionInput[]> {
  const serviceIdByLineId = new Map(lines.map((line) => [line.lineId, line.serviceId]));
  const assignments = await occupancyRepo.findAssignmentsByBookingLines(
    tenantId,
    lines.map((line) => line.lineId),
  );
  return assignments.flatMap((assignment) => {
    // A row written before TD72 has no requirement id: while a service held at most one
    // requirement per type, its type (and leg) named the requirement, so it still does.
    const requirementId =
      assignment.requirementId ??
      legacyRequirementId(
        serviceMap.get(serviceIdByLineId.get(assignment.bookingLineId)!),
        assignment.legIndex,
        assignment.resourceType,
      );
    return requirementId ? [{ requirementId, resourceId: assignment.resourceId }] : [];
  });
}

function legacyRequirementId(
  service: Service | undefined,
  legIndex: number | null,
  resourceType: ResourceType,
): string | null {
  if (!service) return null;
  const matches = locateRequirements(service).filter(
    (located) => located.legIndex === legIndex && located.requirement.type === resourceType,
  );
  return matches.length === 1 ? matches[0].requirement.id : null;
}

// M23-S03 (UC-069) — a customer reschedule's body-supplied resourceSelections overrides the
// default replay for whichever requirement it names; every other requirement keeps replaying its
// existing pick. Same precedence POST /bookings gives a fresh submission over nothing to replay —
// an override entry with no matching CUSTOMER_CHOICE requirement is simply unused later by
// resolveCandidateIds, never an error here.
export function mergeResourceSelections(
  replayed: ResourceSelectionInput[],
  overrides: ResourceSelectionInput[],
): ResourceSelectionInput[] {
  if (!overrides.length) return replayed;
  const overriddenIds = new Set(overrides.map((o) => o.requirementId));
  return [...replayed.filter((r) => !overriddenIds.has(r.requirementId)), ...overrides];
}
