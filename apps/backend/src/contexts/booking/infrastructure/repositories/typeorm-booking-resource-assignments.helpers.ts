import { BookingResourceAssignmentSummary } from '../../application/ports/booking-repository.port';

// Extracted from typeorm-booking.repository.ts purely to stay under the file-length/function-length
// caps — the raw-row-to-map grouping is a self-contained, pure transformation independent of the
// query that produces the rows.
export interface ResourceAssignmentRow {
  bookingId: string;
  resourceId: string;
  resourceType: BookingResourceAssignmentSummary['resourceType'];
  resourceName: string;
}

// The same latest-row-per-slot result with the slot's coordinates kept (M23-S47): the booking
// detail needs the line, the leg and the quantity position, and must not collapse a resource used
// on two legs into one.
export interface LatestResourceAssignmentRow extends ResourceAssignmentRow {
  bookingLineId: string;
  legIndex: number | null;
  quantityPosition: number | null;
  requirementId: string | null;
}

// Generic grouping shared by findLinesByBookingId/findAttendeesByBookingId
// (typeorm-booking.repository.ts) — both batch-load a child table for a page of bookings and need
// the exact same "group flat rows by their own bookingId" shape.
export function groupByBookingId<T extends { bookingId: string }>(items: T[]): Map<string, T[]> {
  const byBookingId = new Map<string, T[]>();
  for (const item of items) {
    const list = byBookingId.get(item.bookingId) ?? [];
    list.push(item);
    byBookingId.set(item.bookingId, list);
  }
  return byBookingId;
}

// Deduplicated by resourceId per booking — a resource assigned across 2+ lines/legs of the same
// booking is listed once, not once per line.
export function groupResourceAssignmentsByBookingId(
  rows: readonly ResourceAssignmentRow[],
): Map<string, BookingResourceAssignmentSummary[]> {
  const resourceAssignmentsByBookingId = new Map<string, BookingResourceAssignmentSummary[]>();
  const seenResourceIdsByBookingId = new Map<string, Set<string>>();

  for (const row of rows) {
    const seenResourceIds = seenResourceIdsByBookingId.get(row.bookingId) ?? new Set<string>();
    if (seenResourceIds.has(row.resourceId)) continue;
    seenResourceIds.add(row.resourceId);
    seenResourceIdsByBookingId.set(row.bookingId, seenResourceIds);

    const list = resourceAssignmentsByBookingId.get(row.bookingId) ?? [];
    list.push({
      resourceId: row.resourceId,
      resourceType: row.resourceType,
      resourceName: row.resourceName,
    });
    resourceAssignmentsByBookingId.set(row.bookingId, list);
  }

  return resourceAssignmentsByBookingId;
}

// The slot a latest-assignment read picks one row of: the requirement a row filled (TD72), or its
// resource type for a row that has no requirement (the degenerate LOCATION, and a row written
// before requirements had ids that the migration could not attribute).
const REQUIREMENT_SLOT = "COALESCE(blra.requirement_id::text, 'type:' || blra.resource_type)";

// booking_line_resource_assignments is append-only: a reassign (or a reschedule onto another
// resource) adds a row and keeps the old one. Keep only the latest row of each slot — line +
// requirement + leg + quantity position (a bundled line holds one row per requirement, all with a
// null leg) — i.e. the resource a booking is on now, or was on when it ended. `id DESC`
// breaks a tie between two rows written in the same millisecond. $1 = tenant id, $2 = booking
// ids. Rows come back as LatestResourceAssignmentRow (the list read ignores the slot columns).
export const LATEST_RESOURCE_ASSIGNMENTS_SQL = `
  SELECT DISTINCT ON (blra.booking_line_id, ${REQUIREMENT_SLOT}, blra.leg_index, blra.quantity_position)
         bl.booking_id AS "bookingId",
         blra.booking_line_id AS "bookingLineId",
         blra.leg_index AS "legIndex",
         blra.quantity_position AS "quantityPosition",
         blra.requirement_id AS "requirementId",
         blra.resource_id AS "resourceId",
         blra.resource_type AS "resourceType",
         blra.resource_name_at_assignment AS "resourceName"
  FROM booking.booking_line_resource_assignments blra
  JOIN booking.booking_lines bl
    ON bl.line_id = blra.booking_line_id AND bl.tenant_id = blra.tenant_id
  WHERE blra.tenant_id = $1 AND bl.booking_id = ANY($2::uuid[])
  ORDER BY blra.booking_line_id, ${REQUIREMENT_SLOT}, blra.leg_index, blra.quantity_position,
           blra.assigned_at DESC, blra.id DESC
`;
