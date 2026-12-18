import { Booking } from '../../domain/booking.aggregate';
import { BookingLine } from '../../domain/booking-line.entity';
import { ResourceType } from '../../domain/resource.types';
import { Service } from '../../domain/service.aggregate';
import { BookingLineResourceAssignment } from '../ports/booking-repository.port';
import { BookingLineOccupancyRow } from '../ports/resource-occupancy-repository.port';
import { ResourceRequirement } from '../../domain/resource-requirement';
import {
  findRequirementForAssignment,
  requirementsOf,
} from './future-commitment-alternatives.helpers';

// Who picked the resource. Null when the service no longer declares a requirement for that
// resource type, so a wrong tag is never shown (M23-S47 decision 3).
export type BookingResourceOrigin = 'CUSTOMER_CHOICE' | 'SYSTEM_ASSIGNED';

// One resource of a flat (non-legged) booking line. A fungible pool is one entry with the number of
// units reserved and no name: the pool never exposes which unit was reserved.
export interface BookingLineResourceEntryDetail {
  lineId: string;
  serviceName: string;
  resourceType: ResourceType;
  // The requirement the resource filled and its tenant-entered label (TD72); null for a row the
  // service's current requirements cannot attribute (written before requirement ids, or the
  // requirement was edited away).
  requirementId: string | null;
  requirementLabel: string | null;
  resourceName: string | null;
  origin: BookingResourceOrigin | null;
  quantity: number | null;
}

// One resource of one leg of a legged booking line, in leg order. The times come from the live
// occupancy row and are null once it is gone (cancel, reject, the 90-day purge): they are never
// derived from the service's current leg durations, which may have changed since the booking.
export interface BookingItineraryLegDetail {
  lineId: string;
  serviceName: string;
  legIndex: number;
  legName: string | null;
  resourceType: ResourceType;
  requirementId: string | null;
  requirementLabel: string | null;
  resourceName: string;
  startsAt: string | null;
  endsAt: string | null;
}

export interface BookingDetailResources {
  resources: BookingLineResourceEntryDetail[];
  itinerary: BookingItineraryLegDetail[];
}

export interface BuildBookingDetailResourcesParams {
  booking: Booking;
  serviceMap: ReadonlyMap<string, Service>;
  assignments: readonly BookingLineResourceAssignment[];
  occupancyRows: readonly BookingLineOccupancyRow[];
}

function originOf(selectionMode: string | undefined): BookingResourceOrigin | null {
  if (selectionMode === 'CUSTOMER_CHOICE') return 'CUSTOMER_CHOICE';
  if (selectionMode === 'AUTO_ANY') return 'SYSTEM_ASSIGNED';
  return null;
}

// A requirement's identity inside a line: its id, or the resource type when the requirement is
// unknown (a legacy row that two same-type requirements make ambiguous, or an edited-away one).
function slotKey(
  assignment: BookingLineResourceAssignment,
  requirement: ResourceRequirement | null,
): string {
  return requirement ? requirement.id : `type:${assignment.resourceType}`;
}

function poolEntry(
  line: BookingLine,
  assignment: BookingLineResourceAssignment,
  requirement: ResourceRequirement | null,
): BookingLineResourceEntryDetail {
  return {
    lineId: line.lineId,
    serviceName: line.serviceNameAtBooking,
    resourceType: assignment.resourceType,
    requirementId: requirement?.id ?? null,
    requirementLabel: requirement?.label ?? null,
    resourceName: null,
    origin: null,
    quantity: 1,
  };
}

// Collects the flat entries of a booking: one per (line, requirement, resource), except a fungible
// pool, which is one per (line, requirement) counting the units reserved.
class FlatResourceCollector {
  readonly entries: BookingLineResourceEntryDetail[] = [];
  private readonly pools = new Map<string, BookingLineResourceEntryDetail>();
  private readonly seen = new Set<string>();

  add(
    line: BookingLine,
    assignment: BookingLineResourceAssignment,
    requirement: ResourceRequirement | null,
  ): void {
    const selectionMode = requirement?.selectionMode;
    // The default shape (a single location, no resource field) has nothing to show: an explicit
    // NONE requirement, or a service that declares no requirement at all and so booked the
    // tenant's implicit LOCATION.
    if (selectionMode === 'NONE') return;
    if (selectionMode === undefined && assignment.resourceType === ResourceType.LOCATION) return;
    if (selectionMode === 'AUTO_FUNGIBLE_POOL') this.addToPool(line, assignment, requirement);
    else this.addResource(line, assignment, requirement);
  }

  private addToPool(
    line: BookingLine,
    assignment: BookingLineResourceAssignment,
    requirement: ResourceRequirement | null,
  ): void {
    const key = `${line.lineId}:${slotKey(assignment, requirement)}`;
    const pool = this.pools.get(key);
    if (pool) {
      pool.quantity = (pool.quantity ?? 0) + 1;
      return;
    }
    const entry = poolEntry(line, assignment, requirement);
    this.pools.set(key, entry);
    this.entries.push(entry);
  }

  private addResource(
    line: BookingLine,
    assignment: BookingLineResourceAssignment,
    requirement: ResourceRequirement | null,
  ): void {
    const key = `${line.lineId}:${slotKey(assignment, requirement)}:${assignment.resourceId}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.entries.push({
      lineId: line.lineId,
      serviceName: line.serviceNameAtBooking,
      resourceType: assignment.resourceType,
      requirementId: requirement?.id ?? null,
      requirementLabel: requirement?.label ?? null,
      resourceName: assignment.resourceName,
      origin: originOf(requirement?.selectionMode),
      quantity: null,
    });
  }
}

function buildFlatResources(
  params: BuildBookingDetailResourcesParams,
): BookingLineResourceEntryDetail[] {
  const { booking, serviceMap, assignments } = params;
  const collector = new FlatResourceCollector();

  for (const line of booking.lines) {
    const service = serviceMap.get(line.serviceId);
    const flatAssignments = assignments.filter(
      (a) => a.bookingLineId === line.lineId && a.legIndex === null,
    );
    const requirements = requirementsOf(service, null);
    const placed = flatAssignments.map((assignment) => ({
      assignment,
      requirement: findRequirementForAssignment(service, null, assignment),
    }));
    // Requirement position first; an assignment no requirement claims goes last, by type.
    placed.sort(
      (a, b) =>
        positionOf(requirements, a.requirement) - positionOf(requirements, b.requirement) ||
        a.assignment.resourceType.localeCompare(b.assignment.resourceType),
    );
    for (const { assignment, requirement } of placed) collector.add(line, assignment, requirement);
  }
  return collector.entries;
}

function positionOf(
  requirements: readonly ResourceRequirement[],
  requirement: ResourceRequirement | null,
): number {
  const index = requirement ? requirements.indexOf(requirement) : -1;
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

// The leg assignments of one line, in leg order, then requirement position, then type name for
// an assignment no requirement claims.
function legAssignmentsInOrder(
  line: BookingLine,
  service: Service | undefined,
  assignments: readonly BookingLineResourceAssignment[],
) {
  return assignments
    .filter((a) => a.bookingLineId === line.lineId && a.legIndex !== null)
    .map((assignment) => ({
      assignment,
      requirement: findRequirementForAssignment(service, assignment.legIndex, assignment),
    }))
    .sort(
      (a, b) =>
        a.assignment.legIndex! - b.assignment.legIndex! ||
        positionOf(requirementsOf(service, a.assignment.legIndex), a.requirement) -
          positionOf(requirementsOf(service, b.assignment.legIndex), b.requirement) ||
        a.assignment.resourceType.localeCompare(b.assignment.resourceType),
    );
}

function buildItinerary(params: BuildBookingDetailResourcesParams): BookingItineraryLegDetail[] {
  const { booking, serviceMap, assignments, occupancyRows } = params;
  const legs: BookingItineraryLegDetail[] = [];

  for (const line of booking.lines) {
    const service = serviceMap.get(line.serviceId);
    for (const { assignment, requirement } of legAssignmentsInOrder(line, service, assignments)) {
      const legIndex = assignment.legIndex!;
      if (requirement?.selectionMode === 'NONE') continue;
      const row = occupancyRows.find(
        (r) =>
          r.bookingLineId === line.lineId &&
          r.legIndex === legIndex &&
          r.resourceId === assignment.resourceId,
      );
      legs.push({
        lineId: line.lineId,
        serviceName: line.serviceNameAtBooking,
        legIndex,
        legName: service?.legs?.find((leg) => leg.legIndex === legIndex)?.name ?? null,
        resourceType: assignment.resourceType,
        requirementId: requirement?.id ?? null,
        requirementLabel: requirement?.label ?? null,
        resourceName: assignment.resourceName,
        startsAt: row?.startsAt.toISOString() ?? null,
        endsAt: row?.endsAt.toISOString() ?? null,
      });
    }
  }
  return legs;
}

// The resources and the itinerary of a booking detail (M23-S47). Pure: the caller supplies the
// latest assignment per slot (durable, any status), the occupancy rows that still exist, and the
// services whose current requirements decide the origin tag.
export function buildBookingDetailResources(
  params: BuildBookingDetailResourcesParams,
): BookingDetailResources {
  return { resources: buildFlatResources(params), itinerary: buildItinerary(params) };
}
