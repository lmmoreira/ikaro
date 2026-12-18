import { mapSequentially } from '../../../../shared/utils/sequential';
import { localDayBoundsUTC } from '../../../../shared/utils/calendar-date';
import { Booking } from '../../domain/booking.aggregate';
import { FutureCommitmentExceptionReassignTargetInvalidError } from '../../domain/errors/future-commitment-exception.error';
import { Resource } from '../../domain/resource.aggregate';
import { AvailabilityService } from '../../domain/services/availability.service';
import { Service } from '../../domain/service.aggregate';
import {
  BookingLineOccupancyRow,
  IResourceOccupancyRepository,
  ResourceOccupancyCandidate,
  ResourceOccupancyWindow,
} from '../ports/resource-occupancy-repository.port';
import { IResourceRepository } from '../ports/resource-repository.port';
import { ITenantLockPort } from '../ports/tenant-lock.port';
import {
  findRequirementForAssignment,
  isInPool,
  requirementsDiscloseResource,
  sharedRequirementLabel,
} from './future-commitment-alternatives.helpers';
import { Retarget, recordedGap, retargetedWindow } from './resource-reassignment-window.helpers';

export type ReassignTarget = { resourceId: string } | { mode: 'AUTO' };

export interface ReassignBookingDeps {
  resourceRepo: IResourceRepository;
  occupancyRepo: IResourceOccupancyRepository;
  tenantLock: ITenantLockPort;
  availabilityService: AvailabilityService;
}

export interface ReassignBookingParams {
  tenantId: string;
  booking: Booking;
  serviceMap: Map<string, Service>;
  sourceResourceId: string;
  target: ReassignTarget;
  timezone: string;
  // settings.booking.serviceBufferMinutes — what a service with a null buffer inherits.
  tenantServiceBufferMinutes: number;
}

// UC-077 REASSIGN — moves the booking's occupancy on `sourceResourceId` to another resource at the
// exact same window: time, price and status are untouched, so the booking aggregate is not modified
// and no BookingRescheduled is emitted. Lines on other resources of a bundle keep their rows.
//
// The target is validated against the booking's own requirement(s) — active, same type, inside the
// requirement's pool, not already one of this booking's resources, and free at every affected
// window (excluding the booking's own lines). Must be called inside the caller's txManager.run():
// it takes advisory locks, then deletes and re-inserts occupancy rows.
export interface ReassignBookingResult {
  targetResourceId: string;
  targetResourceName: string;
  // True only when the customer is meant to see which resource now serves the booking.
  disclosesResource: boolean;
  // The label of the requirement the moved resource filled, set only when the resource is
  // disclosed and every affected row filled that one requirement (TD72); null otherwise.
  requirementLabel: string | null;
}

export async function reassignBookingResource(
  deps: ReassignBookingDeps,
  params: ReassignBookingParams,
): Promise<ReassignBookingResult> {
  const { occupancyRepo } = deps;
  const { tenantId, booking, sourceResourceId } = params;

  const lineIds = booking.lines.map((l) => l.lineId);
  const rows = await occupancyRepo.findOccupancyByBookingLines(tenantId, lineIds);
  const affected = rows.filter((r) => r.resourceId === sourceResourceId);
  if (affected.length === 0) {
    throw new FutureCommitmentExceptionReassignTargetInvalidError(
      'the booking no longer occupies the resource',
    );
  }

  const { candidates, disclosesResource, requirementLabel } = await loadCandidates(
    deps,
    params,
    rows,
    affected,
  );
  const chosen = await moveToChosenTarget(deps, params, { rows, affected, candidates });
  return {
    targetResourceId: chosen.id,
    targetResourceName: chosen.name,
    disclosesResource,
    requirementLabel,
  };
}

// Locks the candidates, picks the free one the manager asked for (or the least busy), and moves
// the affected rows onto it.
async function moveToChosenTarget(
  deps: ReassignBookingDeps,
  params: ReassignBookingParams,
  found: {
    rows: BookingLineOccupancyRow[];
    affected: BookingLineOccupancyRow[];
    candidates: Resource[];
  },
): Promise<Resource> {
  const { tenantId, booking, sourceResourceId } = params;
  const { rows, affected, candidates } = found;
  const lineIds = booking.lines.map((l) => l.lineId);
  await deps.tenantLock.lockResources(
    tenantId,
    candidates.map((c) => c.id),
  );
  const retarget = (row: BookingLineOccupancyRow, target: Resource) =>
    retargetedWindow(deps.availabilityService, params, row, target);
  const free = await filterFreeCandidates(
    deps.occupancyRepo,
    { tenantId, bookingLineIds: lineIds, retarget },
    candidates,
    affected,
  );
  const chosen = await pickTarget(deps, params, free, candidates, affected);
  await moveAffectedRows(
    deps.occupancyRepo,
    { tenantId, lineIds, retarget },
    rows,
    sourceResourceId,
    chosen,
  );
  return chosen;
}

async function loadCandidates(
  deps: ReassignBookingDeps,
  params: ReassignBookingParams,
  allRows: BookingLineOccupancyRow[],
  affected: BookingLineOccupancyRow[],
): Promise<{
  candidates: Resource[];
  disclosesResource: boolean;
  requirementLabel: string | null;
}> {
  const { tenantId, booking, serviceMap, sourceResourceId, target } = params;
  const type = affected[0].resourceType;
  const linesById = new Map(booking.lines.map((l) => [l.lineId, l]));
  const requirements = affected.map((row) =>
    findRequirementForAssignment(
      serviceMap.get(linesById.get(row.bookingLineId)?.serviceId ?? ''),
      row.legIndex,
      row,
    ),
  );
  const pools = requirements.map((r) => r?.resourcePoolIds ?? null);
  const disclosesResource = requirementsDiscloseResource(requirements);
  const requirementLabel = disclosesResource ? sharedRequirementLabel(requirements) : null;
  const alreadyOnBooking = new Set(allRows.map((r) => r.resourceId));

  if ('resourceId' in target) {
    const resource = await deps.resourceRepo.findById(target.resourceId, tenantId);
    assertValidExplicitTarget(resource, type, pools, alreadyOnBooking, sourceResourceId);
    return { candidates: [resource!], disclosesResource, requirementLabel };
  }
  const active = await deps.resourceRepo.findByTenant(tenantId, { type, isActive: true });
  const candidates = active.filter(
    (r) => !alreadyOnBooking.has(r.id) && pools.every((pool) => isInPool(pool, r.id)),
  );
  return { candidates, disclosesResource, requirementLabel };
}

function assertValidExplicitTarget(
  resource: Resource | null,
  type: Resource['type'],
  pools: (string[] | null)[],
  alreadyOnBooking: Set<string>,
  sourceResourceId: string,
): void {
  if (!resource) throw invalid('the resource does not exist');
  if (!resource.isActive) throw invalid('the resource is not active');
  if (resource.type !== type) throw invalid('the resource is not of the required type');
  if (resource.id === sourceResourceId || alreadyOnBooking.has(resource.id)) {
    throw invalid('the booking already uses this resource');
  }
  if (!pools.every((pool) => isInPool(pool, resource.id))) {
    throw invalid('the resource is outside the service requirement pool');
  }
}

async function filterFreeCandidates(
  occupancyRepo: IResourceOccupancyRepository,
  ctx: { tenantId: string; bookingLineIds: string[]; retarget: Retarget },
  candidates: Resource[],
  affected: BookingLineOccupancyRow[],
): Promise<Resource[]> {
  const { tenantId, bookingLineIds, retarget } = ctx;
  const windows: ResourceOccupancyWindow[] = candidates.flatMap((c) =>
    affected.map((row) => ({
      resourceId: c.id,
      startsAt: row.startsAt,
      endsAt: retarget(row, c).endsAt,
    })),
  );
  const conflicting = await occupancyRepo.findConflictingWindows(tenantId, windows, bookingLineIds);
  const busy = new Set(conflicting.map((w) => w.resourceId));
  return candidates.filter((c) => !busy.has(c.id));
}

// An explicit target that is not free is an error the manager can act on; AUTO with no free
// candidate is the same outcome (the entry stays OPEN), reported through the same error.
async function pickTarget(
  deps: ReassignBookingDeps,
  params: ReassignBookingParams,
  free: Resource[],
  candidates: Resource[],
  affected: BookingLineOccupancyRow[],
): Promise<Resource> {
  if ('resourceId' in params.target) {
    if (free.length === 0) throw invalid('the resource is busy at this time');
    return free[0];
  }
  if (free.length === 0) {
    throw invalid(
      candidates.length === 0
        ? 'no eligible resource exists'
        : 'every eligible resource is busy at this time',
    );
  }
  const earliest = affected.reduce(
    (min, row) => (row.startsAt < min ? row.startsAt : min),
    affected[0].startsAt,
  );
  const { start, end } = localDayBoundsUTC(earliest, params.timezone);
  const workload = await deps.occupancyRepo.countActiveByResource(
    params.tenantId,
    free.map((r) => r.id),
    start,
    end,
  );
  return [...free].sort(
    (a, b) => (workload.get(a.id) ?? 0) - (workload.get(b.id) ?? 0) || a.id.localeCompare(b.id),
  )[0];
}

// release() deletes every row of the given lines, so the unaffected rows (other resources of a
// bundle) are re-inserted exactly as read, next to the moved ones.
async function moveAffectedRows(
  occupancyRepo: IResourceOccupancyRepository,
  ctx: { tenantId: string; lineIds: string[]; retarget: Retarget },
  rows: BookingLineOccupancyRow[],
  sourceResourceId: string,
  target: Resource,
): Promise<void> {
  const { tenantId, lineIds, retarget } = ctx;
  await occupancyRepo.release(tenantId, lineIds);
  const groups = new Map<string, BookingLineOccupancyRow[]>();
  for (const row of rows) {
    const key = `${row.bookingLineId}|${row.lockState}|${row.holdExpiresAt?.getTime() ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  await mapSequentially([...groups.values()], (group) => {
    const first = group[0];
    return occupancyRepo.assign(
      tenantId,
      first.bookingLineId,
      group.map((row) => toMovedCandidate(row, sourceResourceId, target, retarget)),
      first.lockState,
      first.holdExpiresAt,
    );
  });
}

function toMovedCandidate(
  row: BookingLineOccupancyRow,
  sourceResourceId: string,
  target: Resource,
  retarget: Retarget,
): ResourceOccupancyCandidate {
  const moved = row.resourceId === sourceResourceId;
  const window = moved ? retarget(row, target) : { endsAt: row.endsAt, gap: recordedGap(row) };
  return {
    resourceId: moved ? target.id : row.resourceId,
    requirementId: row.requirementId,
    resourceType: row.resourceType,
    resourceName: moved ? target.name : row.resourceName,
    legIndex: row.legIndex,
    quantityPosition: row.quantityPosition,
    startsAt: row.startsAt,
    endsAt: window.endsAt,
    gapMinutes: window.gap?.minutes ?? null,
    gapSource: window.gap?.source ?? null,
    // Persistence ignores these two (docs on ResourceOccupancyCandidate); they only shape
    // booking-creation responses.
    selectionMode: 'NONE',
    isBundleMember: false,
  };
}

function invalid(reason: string): FutureCommitmentExceptionReassignTargetInvalidError {
  return new FutureCommitmentExceptionReassignTargetInvalidError(reason);
}
