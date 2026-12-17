import { EntityManager, getMetadataArgsStorage } from 'typeorm';
import { ResourceOccupancyCandidate } from '../../application/ports/resource-occupancy-repository.port';
import { BookingLineResourceAssignmentEntity } from '../entities/booking-line-resource-assignment.entity';
import { ResourceType } from '../../domain/resource.types';
import { ResourceOccupancyEntity } from '../entities/resource-occupancy.entity';
import {
  buildOccupancyRows,
  INSERT_FRESH_ASSIGNMENTS_SQL,
  INSERT_OCCUPANCY_SQL,
  UPSERT_ASSIGNMENTS_SQL,
  upsertBookingLineResourceAssignments,
} from './typeorm-resource-occupancy.write-queries';

// The two bulk INSERTs list their columns by hand (an unnested multi-row insert cannot be derived
// from the entity the way manager.insert() does). These guards fail the moment an entity gains or
// loses a column without the SQL following, instead of the column silently missing from every
// bulk-inserted row.
function databaseColumns(entity: abstract new () => object): string[] {
  return getMetadataArgsStorage()
    .filterColumns(entity)
    .map((column) => column.options.name ?? column.propertyName)
    .sort();
}

function insertedColumns(sql: string): string[] {
  const list = /INSERT INTO\s+\S+\s*\(([^)]+)\)/.exec(sql)?.[1] ?? '';
  return list
    .split(',')
    .map((column) => column.trim())
    .filter(Boolean)
    .sort();
}

describe('resource_occupancy bulk INSERT statements', () => {
  it('INSERT_OCCUPANCY_SQL lists exactly the columns of ResourceOccupancyEntity', () => {
    expect(insertedColumns(INSERT_OCCUPANCY_SQL)).toEqual(databaseColumns(ResourceOccupancyEntity));
  });

  it('INSERT_FRESH_ASSIGNMENTS_SQL lists exactly the columns of BookingLineResourceAssignmentEntity', () => {
    expect(insertedColumns(INSERT_FRESH_ASSIGNMENTS_SQL)).toEqual(
      databaseColumns(BookingLineResourceAssignmentEntity),
    );
  });

  it('INSERT_OCCUPANCY_SQL unnests one array per inserted column', () => {
    const parameters = INSERT_OCCUPANCY_SQL.match(/\$\d+::/g) ?? [];

    expect(parameters).toHaveLength(insertedColumns(INSERT_OCCUPANCY_SQL).length);
  });

  it('buildOccupancyRows copies the gap minutes and origin from each candidate (M18-S10)', () => {
    const candidate = (gapMinutes: number | null, gapSource: 'SERVICE_BUFFER' | null) => ({
      resourceId: 'resource-1',
      resourceType: ResourceType.ROOM,
      resourceName: 'Sala',
      requirementId: null,
      legIndex: null,
      quantityPosition: null,
      startsAt: new Date('2026-06-01T10:00:00.000Z'),
      endsAt: new Date('2026-06-01T11:00:00.000Z'),
      gapMinutes,
      gapSource,
      selectionMode: 'NONE' as const,
      isBundleMember: false,
    });

    const rows = buildOccupancyRows([candidate(15, 'SERVICE_BUFFER'), candidate(null, null)], {
      tenantId: 'tenant-1',
      assignmentIds: new Map([['resource-1||-1|-1', 'assignment-1']]),
      lockState: 'COMMITTED',
      holdExpiresAt: null,
      now: new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(rows.map((r) => [r.gapMinutes, r.gapSource])).toEqual([
      [15, 'SERVICE_BUFFER'],
      [null, null],
    ]);
  });
});

// TD72: the assignment row is identified by the requirement it fills, not by the resource type.
describe('booking_line_resource_assignments upsert (TD72)', () => {
  const REQUIREMENT_A = '10000000-0000-4000-8000-0000000072e1';
  const REQUIREMENT_B = '10000000-0000-4000-8000-0000000072e2';

  const candidate = (requirementId: string | null): ResourceOccupancyCandidate => ({
    resourceId: 'resource-1',
    requirementId,
    resourceType: ResourceType.EQUIPMENT,
    resourceName: 'Kit',
    legIndex: null,
    quantityPosition: null,
    startsAt: new Date('2026-06-01T10:00:00.000Z'),
    endsAt: new Date('2026-06-01T11:00:00.000Z'),
    gapMinutes: null,
    gapSource: null,
    selectionMode: 'AUTO_ANY',
    isBundleMember: false,
  });

  it('writes requirement_id and conflicts on the requirement, refreshing assigned_at only', () => {
    expect(insertedColumns(UPSERT_ASSIGNMENTS_SQL)).toContain('requirement_id');
    expect(UPSERT_ASSIGNMENTS_SQL).toMatch(
      /ON CONFLICT \(.*COALESCE\(requirement_id, '00000000-0000-0000-0000-000000000000'::uuid\)\)/s,
    );
    expect(UPSERT_ASSIGNMENTS_SQL).toContain('DO UPDATE SET assigned_at = EXCLUDED.assigned_at');
    expect(UPSERT_ASSIGNMENTS_SQL).not.toMatch(/SET\s+(resource_id|requirement_id|resource_name)/);
  });

  it('passes each candidate requirement id and keys the returned ids by requirement', async () => {
    const query = jest.fn().mockResolvedValue([
      {
        id: 'row-a',
        resource_id: 'resource-1',
        requirement_id: REQUIREMENT_A,
        leg_index: null,
        quantity_position: null,
      },
      {
        id: 'row-b',
        resource_id: 'resource-1',
        requirement_id: REQUIREMENT_B,
        leg_index: null,
        quantity_position: null,
      },
    ]);

    const ids = await upsertBookingLineResourceAssignments(
      { query } as unknown as EntityManager,
      'tenant-1',
      'line-1',
      [candidate(REQUIREMENT_A), candidate(REQUIREMENT_B)],
      new Date('2026-06-01T09:00:00.000Z'),
    );

    expect(query.mock.calls[1][1][9]).toEqual([REQUIREMENT_A, REQUIREMENT_B]);
    // The same resource filling two requirements of one line keeps two assignment rows.
    expect([...ids.values()].sort()).toEqual(['row-a', 'row-b']);
  });

  it('gives each occupancy row the assignment of its own requirement', () => {
    const rows = buildOccupancyRows([candidate(REQUIREMENT_A), candidate(REQUIREMENT_B)], {
      tenantId: 'tenant-1',
      assignmentIds: new Map([
        [`resource-1|${REQUIREMENT_A}|-1|-1`, 'row-a'],
        [`resource-1|${REQUIREMENT_B}|-1|-1`, 'row-b'],
      ]),
      lockState: 'COMMITTED',
      holdExpiresAt: null,
      now: new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(rows.map((row) => row.bookingLineResourceAssignmentId)).toEqual(['row-a', 'row-b']);
  });

  it('keys a candidate without a requirement (the degenerate LOCATION) apart from any requirement', () => {
    expect(() =>
      buildOccupancyRows([candidate(null)], {
        tenantId: 'tenant-1',
        assignmentIds: new Map([[`resource-1|${REQUIREMENT_A}|-1|-1`, 'row-a']]),
        lockState: 'COMMITTED',
        holdExpiresAt: null,
        now: new Date('2026-01-01T00:00:00.000Z'),
      }),
    ).toThrow('no assignment id');
  });
});
