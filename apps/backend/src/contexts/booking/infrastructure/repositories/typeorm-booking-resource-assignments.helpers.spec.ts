import { ResourceType } from '../../domain/resource.types';
import {
  groupResourceAssignmentsByBookingId,
  LATEST_RESOURCE_ASSIGNMENTS_SQL,
  ResourceAssignmentRow,
} from './typeorm-booking-resource-assignments.helpers';

function makeRow(overrides: Partial<ResourceAssignmentRow> = {}): ResourceAssignmentRow {
  return {
    bookingId: 'booking-1',
    resourceId: 'res-camila',
    resourceType: ResourceType.STAFF,
    resourceName: 'Camila Duarte',
    ...overrides,
  };
}

describe('groupResourceAssignmentsByBookingId', () => {
  it('returns an empty map for no rows', () => {
    expect(groupResourceAssignmentsByBookingId([])).toEqual(new Map());
  });

  it('groups multiple resources for the same booking', () => {
    const result = groupResourceAssignmentsByBookingId([
      makeRow({ resourceId: 'res-camila', resourceName: 'Camila Duarte' }),
      makeRow({
        resourceId: 'res-sala-1',
        resourceType: ResourceType.ROOM,
        resourceName: 'Sala 1',
      }),
    ]);

    expect(result.get('booking-1')).toEqual([
      { resourceId: 'res-camila', resourceType: ResourceType.STAFF, resourceName: 'Camila Duarte' },
      { resourceId: 'res-sala-1', resourceType: ResourceType.ROOM, resourceName: 'Sala 1' },
    ]);
  });

  it('keeps separate bookings in separate map entries', () => {
    const result = groupResourceAssignmentsByBookingId([
      makeRow({ bookingId: 'booking-1' }),
      makeRow({ bookingId: 'booking-2', resourceId: 'res-sala-1', resourceName: 'Sala 1' }),
    ]);

    expect(result.get('booking-1')).toHaveLength(1);
    expect(result.get('booking-2')).toHaveLength(1);
  });

  it('deduplicates the same resource assigned across multiple lines/legs of one booking', () => {
    const result = groupResourceAssignmentsByBookingId([
      makeRow({ resourceId: 'res-camila' }),
      makeRow({ resourceId: 'res-camila' }),
    ]);

    expect(result.get('booking-1')).toEqual([
      { resourceId: 'res-camila', resourceType: ResourceType.STAFF, resourceName: 'Camila Duarte' },
    ]);
  });
});

// TD72: a line may hold two assignments of one resource type (one per requirement); the latest-row
// slot must tell them apart or the read silently drops one of the two.
describe('LATEST_RESOURCE_ASSIGNMENTS_SQL slot key', () => {
  const distinctOn = /DISTINCT ON \(([^)]*\([^)]*\)[^)]*)\)/s.exec(
    LATEST_RESOURCE_ASSIGNMENTS_SQL,
  )![1];

  it('keys the slot on the requirement, falling back to the type for a row without one', () => {
    expect(distinctOn).toContain(
      "COALESCE(blra.requirement_id::text, 'type:' || blra.resource_type)",
    );
  });

  it('selects the requirement id so the booking detail can tell two same-type rows apart', () => {
    expect(LATEST_RESOURCE_ASSIGNMENTS_SQL).toContain('blra.requirement_id AS "requirementId"');
  });

  it('never keys the slot on the bare resource type', () => {
    expect(distinctOn.replace(/COALESCE\([^)]*\)/g, '')).not.toContain('resource_type');
  });

  it('orders by the same slot key first, so DISTINCT ON keeps the most recently placed row', () => {
    expect(LATEST_RESOURCE_ASSIGNMENTS_SQL).toMatch(
      /ORDER BY blra\.booking_line_id, COALESCE\(blra\.requirement_id::text[^\n]*\n\s*blra\.assigned_at DESC/,
    );
  });
});
