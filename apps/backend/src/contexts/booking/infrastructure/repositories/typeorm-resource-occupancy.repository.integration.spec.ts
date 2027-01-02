// @tier critical

import { DataSource } from 'typeorm';
import { TenantEntityBuilder } from '../../../../test/builders/platform/tenant-entity.builder';
import {
  BookingEntityBuilder,
  BookingLineEntityBuilder,
  ResourceEntityBuilder,
  ServiceEntityBuilder,
} from '../../../../test/builders/booking/index';
import { createTestDataSource } from '../../../../test/test-datasource';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/typeorm-transaction-manager';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { BookingSlotUnavailableError } from '../../domain/errors/booking-domain.error';
import { ResourceType } from '../../domain/resource.types';
import { ResourceOccupancyCandidate } from '../../application/ports/resource-occupancy-repository.port';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { ResourceEntity } from '../entities/resource.entity';
import { BookingEntity } from '../entities/booking.entity';
import { BookingLineEntity } from '../entities/booking-line.entity';
import { ServiceEntity } from '../entities/service.entity';
import { BookingLineResourceAssignmentEntity } from '../entities/booking-line-resource-assignment.entity';
import { ResourceOccupancyEntity } from '../entities/resource-occupancy.entity';
import { TypeOrmResourceOccupancyRepository } from './typeorm-resource-occupancy.repository';

const TENANT_A = uuidv7();
const TENANT_B = uuidv7();

function candidate(
  resourceId: string,
  startsAt: Date,
  endsAt: Date,
  overrides: Partial<ResourceOccupancyCandidate> = {},
): ResourceOccupancyCandidate {
  return {
    resourceId,
    resourceType: ResourceType.LOCATION,
    resourceName: 'Localização Principal',
    requirementId: null,
    legIndex: null,
    quantityPosition: null,
    startsAt,
    endsAt,
    selectionMode: 'NONE',
    isBundleMember: false,
    gapMinutes: null,
    gapSource: null,
    ...overrides,
  };
}

describe('TypeOrmResourceOccupancyRepository (integration)', () => {
  let dataSource: DataSource;
  let txManager: TypeOrmTransactionManager;
  let repo: TypeOrmResourceOccupancyRepository;
  let resourceA: string;
  let resourceA2: string;
  let resourceB: string;

  // booking_line_resource_assignments.booking_line_id carries a real composite FK to
  // booking_lines(tenant_id, line_id), which in turn FKs to services(tenant_id, id) — every
  // candidate below needs a genuinely persisted service + booking + line.
  async function seedBookingLine(tenantId: string): Promise<string> {
    const service = new ServiceEntityBuilder().withTenantId(tenantId).build();
    await dataSource.getRepository(ServiceEntity).save(service);
    const booking = new BookingEntityBuilder().withTenantId(tenantId).build();
    await dataSource.getRepository(BookingEntity).save(booking);
    const line = new BookingLineEntityBuilder()
      .withTenantId(tenantId)
      .withBookingId(booking.id)
      .withServiceId(service.id)
      .build();
    await dataSource.getRepository(BookingLineEntity).save(line);
    return line.lineId;
  }

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    txManager = new TypeOrmTransactionManager(dataSource);
    repo = new TypeOrmResourceOccupancyRepository();

    await dataSource
      .getRepository(TenantEntity)
      .save([
        new TenantEntityBuilder().withId(TENANT_A).withSlug(`ro-tenant-a-${TENANT_A}`).build(),
        new TenantEntityBuilder().withId(TENANT_B).withSlug(`ro-tenant-b-${TENANT_B}`).build(),
      ]);

    const resourceEntityA = new ResourceEntityBuilder()
      .withTenantId(TENANT_A)
      .withType(ResourceType.LOCATION)
      .build();
    // EQUIPMENT, not LOCATION — a tenant can only have one LOCATION resource
    // (UQ_booking_resources_tenant_location), and this needs a second, genuinely distinct
    // resource under TENANT_A for the multi-candidate (multi-leg) tests below.
    const resourceEntityA2 = new ResourceEntityBuilder()
      .withTenantId(TENANT_A)
      .withType(ResourceType.EQUIPMENT)
      .build();
    const resourceEntityB = new ResourceEntityBuilder()
      .withTenantId(TENANT_B)
      .withType(ResourceType.LOCATION)
      .build();
    await dataSource
      .getRepository(ResourceEntity)
      .save([resourceEntityA, resourceEntityA2, resourceEntityB]);
    resourceA = resourceEntityA.id;
    resourceA2 = resourceEntityA2.id;
    resourceB = resourceEntityB.id;
  });

  afterAll(async () => {
    await dataSource.getRepository(ResourceOccupancyEntity).delete({ tenantId: TENANT_A });
    await dataSource.getRepository(ResourceOccupancyEntity).delete({ tenantId: TENANT_B });
    await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .delete({ tenantId: TENANT_A });
    await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .delete({ tenantId: TENANT_B });
    await dataSource.getRepository(BookingLineEntity).delete({ tenantId: TENANT_A });
    await dataSource.getRepository(BookingLineEntity).delete({ tenantId: TENANT_B });
    await dataSource.getRepository(BookingEntity).delete({ tenantId: TENANT_A });
    await dataSource.getRepository(BookingEntity).delete({ tenantId: TENANT_B });
    await dataSource.getRepository(ServiceEntity).delete({ tenantId: TENANT_A });
    await dataSource.getRepository(ServiceEntity).delete({ tenantId: TENANT_B });
    await dataSource.getRepository(ResourceEntity).delete({ tenantId: TENANT_A });
    await dataSource.getRepository(ResourceEntity).delete({ tenantId: TENANT_B });
    await dataSource.getRepository(TenantEntity).delete({ id: TENANT_A });
    await dataSource.getRepository(TenantEntity).delete({ id: TENANT_B });
    await dataSource.destroy();
  });

  afterEach(async () => {
    await dataSource.getRepository(ResourceOccupancyEntity).delete({ tenantId: TENANT_A });
    await dataSource.getRepository(ResourceOccupancyEntity).delete({ tenantId: TENANT_B });
    await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .delete({ tenantId: TENANT_A });
    await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .delete({ tenantId: TENANT_B });
    await dataSource.getRepository(BookingLineEntity).delete({ tenantId: TENANT_A });
    await dataSource.getRepository(BookingLineEntity).delete({ tenantId: TENANT_B });
    await dataSource.getRepository(BookingEntity).delete({ tenantId: TENANT_A });
    await dataSource.getRepository(BookingEntity).delete({ tenantId: TENANT_B });
    await dataSource.getRepository(ServiceEntity).delete({ tenantId: TENANT_A });
    await dataSource.getRepository(ServiceEntity).delete({ tenantId: TENANT_B });
  });

  it('rejects a genuinely overlapping insert at the DB level via the GIST exclusion constraint', async () => {
    const start = new Date('2026-06-01T10:00:00.000Z');
    const end = new Date('2026-06-01T11:00:00.000Z');
    const lineId1 = await seedBookingLine(TENANT_A);
    const lineId2 = await seedBookingLine(TENANT_A);

    await txManager.run(() =>
      repo.assign(TENANT_A, lineId1, [candidate(resourceA, start, end)], 'COMMITTED', null),
    );

    const overlapStart = new Date('2026-06-01T10:30:00.000Z');
    const overlapEnd = new Date('2026-06-01T11:30:00.000Z');
    await expect(
      txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineId2,
          [candidate(resourceA, overlapStart, overlapEnd)],
          'COMMITTED',
          null,
        ),
      ),
    ).rejects.toBeInstanceOf(BookingSlotUnavailableError);
  });

  it('rejects a genuinely overlapping insert under real concurrency (two parallel transactions)', async () => {
    const start = new Date('2026-06-02T10:00:00.000Z');
    const end = new Date('2026-06-02T11:00:00.000Z');
    const lineId1 = await seedBookingLine(TENANT_A);
    const lineId2 = await seedBookingLine(TENANT_A);

    const results = await Promise.allSettled([
      txManager.run(() =>
        repo.assign(TENANT_A, lineId1, [candidate(resourceA, start, end)], 'COMMITTED', null),
      ),
      txManager.run(() =>
        repo.assign(TENANT_A, lineId2, [candidate(resourceA, start, end)], 'COMMITTED', null),
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      BookingSlotUnavailableError,
    );
  });

  it('allows adjacent (touching, non-overlapping) windows on the same resource (UC-060 A1)', async () => {
    const firstEnd = new Date('2026-06-03T11:00:00.000Z');
    const lineId1 = await seedBookingLine(TENANT_A);
    const lineId2 = await seedBookingLine(TENANT_A);
    await txManager.run(() =>
      repo.assign(
        TENANT_A,
        lineId1,
        [candidate(resourceA, new Date('2026-06-03T10:00:00.000Z'), firstEnd)],
        'COMMITTED',
        null,
      ),
    );

    await expect(
      txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineId2,
          [candidate(resourceA, firstEnd, new Date('2026-06-03T12:00:00.000Z'))],
          'COMMITTED',
          null,
        ),
      ),
    ).resolves.toBeUndefined();
  });

  it('a booking line never conflicts with its own existing commitment when excluded (UC-060 A2)', async () => {
    const lineId = await seedBookingLine(TENANT_A);
    const start = new Date('2026-06-04T10:00:00.000Z');
    const end = new Date('2026-06-04T11:00:00.000Z');
    await txManager.run(() =>
      repo.assign(TENANT_A, lineId, [candidate(resourceA, start, end)], 'COMMITTED', null),
    );

    const conflicts = await txManager.run(() =>
      repo.findConflictingResourceIds(
        TENANT_A,
        [{ resourceId: resourceA, startsAt: start, endsAt: end }],
        [lineId],
      ),
    );
    expect(conflicts).toEqual([]);

    const conflictsWithoutExclusion = await txManager.run(() =>
      repo.findConflictingResourceIds(TENANT_A, [
        { resourceId: resourceA, startsAt: start, endsAt: end },
      ]),
    );
    expect(conflictsWithoutExclusion).toEqual([resourceA]);
  });

  it('scopes the exclusion constraint by tenant_id — two tenants never conflict on their own resources', async () => {
    const start = new Date('2026-06-05T10:00:00.000Z');
    const end = new Date('2026-06-05T11:00:00.000Z');
    const lineIdA = await seedBookingLine(TENANT_A);
    const lineIdB = await seedBookingLine(TENANT_B);

    await txManager.run(() =>
      repo.assign(TENANT_A, lineIdA, [candidate(resourceA, start, end)], 'COMMITTED', null),
    );

    await expect(
      txManager.run(() =>
        repo.assign(TENANT_B, lineIdB, [candidate(resourceB, start, end)], 'COMMITTED', null),
      ),
    ).resolves.toBeUndefined();
  });

  // The test above necessarily uses two different resource ids (resources.id is a global,
  // tenant-independent PRIMARY KEY, per CreateBookingResources's own PK_booking_resources — two
  // tenants can never share one), so it alone can't distinguish "scoped by tenant_id" from
  // "scoped by resource_id" catching the same case. Assert the constraint's own key list directly.
  it("the exclusion constraint's key list includes tenant_id, not just resource_id", async () => {
    const rows: { conkey: string }[] = await dataSource.query(`
      SELECT pg_get_constraintdef(oid) AS conkey
      FROM pg_constraint
      WHERE conname = 'EX_booking_resource_occupancy_locked_window'
    `);
    expect(rows).toHaveLength(1);
    expect(rows[0].conkey).toContain('tenant_id');
  });

  it('release() deletes the occupancy row but preserves the immutable assignment record', async () => {
    const lineId = await seedBookingLine(TENANT_A);
    const start = new Date('2026-06-07T10:00:00.000Z');
    const end = new Date('2026-06-07T11:00:00.000Z');
    await txManager.run(() =>
      repo.assign(TENANT_A, lineId, [candidate(resourceA, start, end)], 'COMMITTED', null),
    );

    await txManager.run(() => repo.release(TENANT_A, [lineId]));

    const occupancyRows = await dataSource
      .getRepository(ResourceOccupancyEntity)
      .find({ where: { tenantId: TENANT_A, resourceId: resourceA } });
    const assignmentRows = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });
    expect(occupancyRows).toHaveLength(0);
    expect(assignmentRows).toHaveLength(1);
  });

  it('a multi-candidate assign() (e.g. a 2-leg service) produces exactly one assignment + one occupancy row per candidate', async () => {
    const lineId = await seedBookingLine(TENANT_A);
    const start = new Date('2026-06-06T10:00:00.000Z');
    const end = new Date('2026-06-06T11:00:00.000Z');
    const legOneCandidate = candidate(resourceA, start, end, { legIndex: 0 });
    const legTwoCandidate = candidate(resourceA2, start, end, {
      legIndex: 1,
      resourceType: ResourceType.EQUIPMENT,
    });

    await txManager.run(() =>
      repo.assign(TENANT_A, lineId, [legOneCandidate, legTwoCandidate], 'COMMITTED', null),
    );

    const assignmentRows = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });
    expect(assignmentRows).toHaveLength(2);

    const occupancyRows = await dataSource
      .getRepository(ResourceOccupancyEntity)
      .find({ where: { tenantId: TENANT_A } });
    const forThisLine = occupancyRows.filter((row) =>
      assignmentRows.some((a) => a.id === row.bookingLineResourceAssignmentId),
    );
    expect(forThisLine).toHaveLength(2);
    expect(forThisLine.map((row) => row.resourceId).sort()).toEqual([resourceA, resourceA2].sort());
  });

  describe('gap origin (M18-S10)', () => {
    async function persistedGaps(): Promise<Array<[number | null, string | null]>> {
      const rows = await dataSource
        .getRepository(ResourceOccupancyEntity)
        .find({ where: { tenantId: TENANT_A }, order: { startsAt: 'ASC' } });
      return rows.map((row) => [row.gapMinutes, row.gapSource]);
    }

    it('assign() persists the gap minutes and origin of each candidate', async () => {
      const lineId = await seedBookingLine(TENANT_A);
      const start = new Date('2026-06-08T10:00:00.000Z');
      const withBuffer = candidate(resourceA, start, new Date('2026-06-08T12:00:00.000Z'), {
        gapMinutes: 60,
        gapSource: 'SERVICE_BUFFER',
        legIndex: 0,
      });
      const withTurnover = candidate(resourceA2, start, new Date('2026-06-08T11:30:00.000Z'), {
        gapMinutes: 30,
        gapSource: 'RESOURCE_TURNOVER',
        legIndex: 1,
        resourceType: ResourceType.EQUIPMENT,
      });

      await txManager.run(() =>
        repo.assign(TENANT_A, lineId, [withBuffer, withTurnover], 'COMMITTED', null),
      );

      const rows = await dataSource
        .getRepository(ResourceOccupancyEntity)
        .find({ where: { tenantId: TENANT_A } });
      const byResource = new Map(rows.map((r) => [r.resourceId, [r.gapMinutes, r.gapSource]]));
      expect(byResource.get(resourceA)).toEqual([60, 'SERVICE_BUFFER']);
      expect(byResource.get(resourceA2)).toEqual([30, 'RESOURCE_TURNOVER']);
    });

    it('a release() + assign() reschedule rewrites the gap with the new window', async () => {
      const lineId = await seedBookingLine(TENANT_A);
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineId,
          [
            candidate(
              resourceA,
              new Date('2026-06-09T10:00:00.000Z'),
              new Date('2026-06-09T11:30:00.000Z'),
              { gapMinutes: 30, gapSource: 'SERVICE_BUFFER' },
            ),
          ],
          'COMMITTED',
          null,
        ),
      );

      await txManager.run(async () => {
        await repo.release(TENANT_A, [lineId]);
        await repo.assign(
          TENANT_A,
          lineId,
          [
            candidate(
              resourceA,
              new Date('2026-06-09T14:00:00.000Z'),
              new Date('2026-06-09T15:15:00.000Z'),
              { gapMinutes: 15, gapSource: 'RESOURCE_TURNOVER' },
            ),
          ],
          'COMMITTED',
          null,
        );
      });

      expect(await persistedGaps()).toEqual([[15, 'RESOURCE_TURNOVER']]);
    });

    it('assignMany() persists the gap of every line of a batch', async () => {
      const lineOne = await seedBookingLine(TENANT_A);
      const lineTwo = await seedBookingLine(TENANT_A);

      await txManager.run(() =>
        repo.assignMany(
          TENANT_A,
          [
            {
              bookingLineId: lineOne,
              candidates: [
                candidate(
                  resourceA,
                  new Date('2026-06-10T10:00:00.000Z'),
                  new Date('2026-06-10T11:10:00.000Z'),
                  { gapMinutes: 10, gapSource: 'SERVICE_BUFFER' },
                ),
              ],
            },
            {
              bookingLineId: lineTwo,
              candidates: [
                candidate(
                  resourceA,
                  new Date('2026-06-11T10:00:00.000Z'),
                  new Date('2026-06-11T11:00:00.000Z'),
                ),
              ],
            },
          ],
          'COMMITTED',
          null,
        ),
      );

      expect(await persistedGaps()).toEqual([
        [10, 'SERVICE_BUFFER'],
        [null, null],
      ]);
    });

    it('findOccupancyByBookingLines returns the stored gap so a reassignment can carry it', async () => {
      const lineId = await seedBookingLine(TENANT_A);
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineId,
          [
            candidate(
              resourceA,
              new Date('2026-06-12T10:00:00.000Z'),
              new Date('2026-06-12T11:20:00.000Z'),
              { gapMinutes: 20, gapSource: 'RESOURCE_TURNOVER' },
            ),
          ],
          'COMMITTED',
          null,
        ),
      );

      const [row] = await txManager.run(() => repo.findOccupancyByBookingLines(TENANT_A, [lineId]));

      expect(row.gapMinutes).toBe(20);
      expect(row.gapSource).toBe('RESOURCE_TURNOVER');
    });

    describe('CHK_booking_resource_occupancy_gap', () => {
      const insertWithGap = async (gapMinutes: number | null, gapSource: string | null) => {
        const lineId = await seedBookingLine(TENANT_A);
        const assignmentId = uuidv7();
        await dataSource.query(
          `INSERT INTO booking.booking_line_resource_assignments
             (id, tenant_id, booking_line_id, resource_id, resource_type, resource_name_at_assignment, assigned_at)
           VALUES ($1, $2, $3, $4, 'LOCATION', 'x', now())`,
          [assignmentId, TENANT_A, lineId, resourceA],
        );
        return dataSource.query(
          `INSERT INTO booking.resource_occupancy
             (id, tenant_id, resource_id, resource_type, source_type,
              booking_line_resource_assignment_id, resource_name_at_assignment, starts_at, ends_at,
              lock_state, created_at, gap_minutes, gap_source)
           VALUES ($1, $2, $3, 'LOCATION', 'BOOKING_LINE', $4, 'x',
                   '2026-07-01T10:00:00Z', '2026-07-01T11:00:00Z', 'COMMITTED', now(), $5, $6)`,
          [uuidv7(), TENANT_A, resourceA, assignmentId, gapMinutes, gapSource],
        );
      };

      it('accepts NULL/NULL and a closed-list source with positive minutes', async () => {
        await expect(insertWithGap(null, null)).resolves.toBeDefined();
        await dataSource.getRepository(ResourceOccupancyEntity).delete({ tenantId: TENANT_A });
        await expect(insertWithGap(15, 'SERVICE_BUFFER')).resolves.toBeDefined();
      });

      it.each([
        ['a source without minutes', null, 'SERVICE_BUFFER'],
        ['minutes without a source', 15, null],
        ['zero minutes', 0, 'SERVICE_BUFFER'],
        ['a source outside the closed list', 15, 'TENANT_DEFAULT'],
      ])('rejects %s', async (_label, minutes, source) => {
        await expect(insertWithGap(minutes, source)).rejects.toThrow(
          /CHK_booking_resource_occupancy_gap/,
        );
      });
    });
  });

  it('a release() + assign() reschedule to the same resource reuses the existing assignment row (immutable, not duplicated)', async () => {
    const lineId = await seedBookingLine(TENANT_A);
    const oldStart = new Date('2026-06-08T10:00:00.000Z');
    const oldEnd = new Date('2026-06-08T11:00:00.000Z');
    await txManager.run(() =>
      repo.assign(TENANT_A, lineId, [candidate(resourceA, oldStart, oldEnd)], 'COMMITTED', null),
    );
    const [originalAssignment] = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });
    // Age the row so "placed again" is observable whatever the clock resolution.
    const placedBefore = new Date(Date.now() - 60 * 60_000);
    await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .update({ id: originalAssignment.id }, { assignedAt: placedBefore });

    const newStart = new Date('2026-06-08T14:00:00.000Z');
    const newEnd = new Date('2026-06-08T15:00:00.000Z');
    await txManager.run(async () => {
      await repo.release(TENANT_A, [lineId]);
      await repo.assign(
        TENANT_A,
        lineId,
        [candidate(resourceA, newStart, newEnd)],
        'COMMITTED',
        null,
      );
    });

    const assignmentRows = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });
    expect(assignmentRows).toHaveLength(1);
    expect(assignmentRows[0].id).toBe(originalAssignment.id);
    // The row is reused, never duplicated, and records that it was placed again: assigned_at is
    // "last placed", which the latest-assignment read orders by (TD72).
    expect(assignmentRows[0].assignedAt.getTime()).toBeGreaterThan(placedBefore.getTime());

    const occupancyRows = await dataSource.getRepository(ResourceOccupancyEntity).find({
      where: { tenantId: TENANT_A, bookingLineResourceAssignmentId: originalAssignment.id },
    });
    expect(occupancyRows).toHaveLength(1);
    expect(occupancyRows[0].startsAt.toISOString()).toBe(newStart.toISOString());
  });

  it("one resource filling two requirements of a line keeps two assignment rows, and a re-placement returns each row's own id", async () => {
    const lineId = await seedBookingLine(TENANT_A);
    const [requirementOne, requirementTwo] = [uuidv7(), uuidv7()];
    // The exclusion constraint forbids one resource in one window twice, so two requirements of a
    // line can share a resource only at different times: adjacent windows, same leg and position.
    const placed = (requirementId: string) => {
      const first = requirementId === requirementOne;
      return {
        ...candidate(
          resourceA,
          new Date(first ? '2026-06-11T10:00:00.000Z' : '2026-06-11T11:00:00.000Z'),
          new Date(first ? '2026-06-11T11:00:00.000Z' : '2026-06-11T12:00:00.000Z'),
        ),
        requirementId,
      };
    };
    await txManager.run(() =>
      repo.assign(
        TENANT_A,
        lineId,
        [placed(requirementOne), placed(requirementTwo)],
        'COMMITTED',
        null,
      ),
    );
    const before = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });

    // Release, then place again in the opposite order: each row must be found by its requirement.
    await txManager.run(async () => {
      await repo.release(TENANT_A, [lineId]);
      await repo.assign(
        TENANT_A,
        lineId,
        [placed(requirementTwo), placed(requirementOne)],
        'COMMITTED',
        null,
      );
    });

    const after = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });
    expect(before).toHaveLength(2);
    expect(after.map((row) => row.id).sort()).toEqual(before.map((row) => row.id).sort());
    const occupancy = await dataSource
      .getRepository(ResourceOccupancyEntity)
      .find({ where: { tenantId: TENANT_A, resourceId: resourceA } });
    const idByRequirement = new Map(after.map((row) => [row.requirementId, row.id]));
    expect(occupancy.map((row) => row.bookingLineResourceAssignmentId).sort()).toEqual(
      [idByRequirement.get(requirementOne), idByRequirement.get(requirementTwo)].sort(),
    );
  });

  it('placing a requirement on a resource that holds a pre-TD72 row (no requirement) adopts that row instead of adding a second one', async () => {
    const lineId = await seedBookingLine(TENANT_A);
    const requirementId = uuidv7();
    const start = new Date('2026-06-10T10:00:00.000Z');
    const end = new Date('2026-06-10T11:00:00.000Z');
    await txManager.run(() =>
      repo.assign(TENANT_A, lineId, [candidate(resourceA, start, end)], 'COMMITTED', null),
    );
    const [legacy] = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });
    expect(legacy.requirementId).toBeNull();

    await txManager.run(async () => {
      await repo.release(TENANT_A, [lineId]);
      await repo.assign(
        TENANT_A,
        lineId,
        [{ ...candidate(resourceA, start, end), requirementId }],
        'COMMITTED',
        null,
      );
    });

    const rows = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(legacy.id);
    expect(rows[0].requirementId).toBe(requirementId);
  });

  it('a multi-candidate release() + assign() reschedule reuses every existing assignment row under the batched write path', async () => {
    const lineId = await seedBookingLine(TENANT_A);
    const oldStart = new Date('2026-06-09T10:00:00.000Z');
    const oldEnd = new Date('2026-06-09T11:00:00.000Z');
    await txManager.run(() =>
      repo.assign(
        TENANT_A,
        lineId,
        [
          candidate(resourceA, oldStart, oldEnd, { legIndex: 0 }),
          candidate(resourceA2, oldStart, oldEnd, {
            legIndex: 1,
            resourceType: ResourceType.EQUIPMENT,
          }),
        ],
        'COMMITTED',
        null,
      ),
    );
    const originalAssignments = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });
    expect(originalAssignments).toHaveLength(2);

    const newStart = new Date('2026-06-09T14:00:00.000Z');
    const newEnd = new Date('2026-06-09T15:00:00.000Z');
    await txManager.run(async () => {
      await repo.release(TENANT_A, [lineId]);
      await repo.assign(
        TENANT_A,
        lineId,
        [
          candidate(resourceA, newStart, newEnd, { legIndex: 0 }),
          candidate(resourceA2, newStart, newEnd, {
            legIndex: 1,
            resourceType: ResourceType.EQUIPMENT,
          }),
        ],
        'COMMITTED',
        null,
      );
    });

    const assignmentRows = await dataSource
      .getRepository(BookingLineResourceAssignmentEntity)
      .find({ where: { tenantId: TENANT_A, bookingLineId: lineId } });
    expect(assignmentRows).toHaveLength(2);
    expect(assignmentRows.map((a) => a.id).sort()).toEqual(
      originalAssignments.map((a) => a.id).sort(),
    );

    const occupancyRows = await dataSource.getRepository(ResourceOccupancyEntity).find({
      where: { tenantId: TENANT_A },
    });
    const forThisLine = occupancyRows.filter((row) =>
      assignmentRows.some((a) => a.id === row.bookingLineResourceAssignmentId),
    );
    expect(forThisLine).toHaveLength(2);
    expect(forThisLine.every((row) => row.startsAt.toISOString() === newStart.toISOString())).toBe(
      true,
    );
  });

  describe('deleteOlderThan (TD40 Story 2)', () => {
    it('deletes a row 91 days past ends_at, keeps a row 89 days past, and never touches booking_line_resource_assignments', async () => {
      const now = new Date('2026-09-17T00:00:00.000Z');
      const cutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      const lineIdOld = await seedBookingLine(TENANT_A);
      const lineIdRecent = await seedBookingLine(TENANT_A);
      const oldEnd = new Date(cutoff.getTime() - 24 * 60 * 60 * 1000); // 91 days past now
      const recentEnd = new Date(cutoff.getTime() + 24 * 60 * 60 * 1000); // 89 days past now

      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineIdOld,
          [candidate(resourceA, new Date(oldEnd.getTime() - 60 * 60 * 1000), oldEnd)],
          'COMMITTED',
          null,
        ),
      );
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineIdRecent,
          [
            candidate(resourceA2, new Date(recentEnd.getTime() - 60 * 60 * 1000), recentEnd, {
              resourceType: ResourceType.EQUIPMENT,
            }),
          ],
          'COMMITTED',
          null,
        ),
      );

      const rowsDeleted = await txManager.run(() => repo.deleteOlderThan(cutoff));

      expect(rowsDeleted).toBe(1);
      const remaining = await dataSource
        .getRepository(ResourceOccupancyEntity)
        .find({ where: { tenantId: TENANT_A } });
      expect(remaining).toHaveLength(1);
      expect(remaining[0].resourceId).toBe(resourceA2);
      const assignmentRows = await dataSource
        .getRepository(BookingLineResourceAssignmentEntity)
        .find({ where: { tenantId: TENANT_A, bookingLineId: lineIdOld } });
      expect(assignmentRows).toHaveLength(1);
    });

    it('deletes rows across every lock_state and every tenant in one unscoped pass', async () => {
      const cutoff = new Date('2026-01-01T00:00:00.000Z');
      const pastEnd = new Date('2025-12-01T10:00:00.000Z');
      const lineIdA = await seedBookingLine(TENANT_A);
      const lineIdB = await seedBookingLine(TENANT_B);

      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineIdA,
          [candidate(resourceA, new Date(pastEnd.getTime() - 60 * 60 * 1000), pastEnd)],
          'REQUESTED',
          null,
        ),
      );
      await txManager.run(() =>
        repo.assign(
          TENANT_B,
          lineIdB,
          [candidate(resourceB, new Date(pastEnd.getTime() - 60 * 60 * 1000), pastEnd)],
          'COMMITTED',
          null,
        ),
      );

      const rowsDeleted = await txManager.run(() => repo.deleteOlderThan(cutoff));

      expect(rowsDeleted).toBe(2);
    });

    // Structural verification, not an EXPLAIN-plan assertion — matches the established style for
    // this class of index in this codebase (see lead_form_answers' own index tests); neither of
    // this job's two direct precedents (IDX_platform_lead_form_submissions_expires_at,
    // IDX_chatbot_messages_created_at) has an EXPLAIN-based test either. A query-plan assertion
    // would also be genuinely fragile here: the planner's choice between an index scan and a
    // sequential scan depends on live table statistics/row counts, which a fresh integration-test
    // database doesn't reliably reproduce.
    it('the standalone ends_at index exists', async () => {
      const rows: { indexname: string }[] = await dataSource.query(`
        SELECT indexname FROM pg_indexes
        WHERE schemaname = 'booking' AND tablename = 'resource_occupancy'
          AND indexname = 'IDX_booking_resource_occupancy_ends_at'
      `);
      expect(rows).toHaveLength(1);
    });
  });

  describe('countActiveByResource (AUTO_ANY tie-break, M23-S01)', () => {
    it('counts only HOLD/COMMITTED rows overlapping the given window, excluding REQUESTED and non-overlapping rows', async () => {
      const lineCommitted = await seedBookingLine(TENANT_A);
      const lineRequested = await seedBookingLine(TENANT_A);
      const lineOutside = await seedBookingLine(TENANT_A);
      const windowStart = new Date('2026-06-10T08:00:00.000Z');
      const windowEnd = new Date('2026-06-10T20:00:00.000Z');

      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineCommitted,
          [
            candidate(
              resourceA,
              new Date('2026-06-10T10:00:00.000Z'),
              new Date('2026-06-10T11:00:00.000Z'),
            ),
          ],
          'COMMITTED',
          null,
        ),
      );
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineRequested,
          [
            candidate(
              resourceA2,
              new Date('2026-06-10T12:00:00.000Z'),
              new Date('2026-06-10T13:00:00.000Z'),
              { resourceType: ResourceType.EQUIPMENT },
            ),
          ],
          'REQUESTED',
          null,
        ),
      );
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineOutside,
          [
            candidate(
              resourceA,
              new Date('2026-06-11T10:00:00.000Z'),
              new Date('2026-06-11T11:00:00.000Z'),
            ),
          ],
          'COMMITTED',
          null,
        ),
      );

      const counts = await txManager.run(() =>
        repo.countActiveByResource(TENANT_A, [resourceA, resourceA2], windowStart, windowEnd),
      );

      expect(counts.get(resourceA)).toBe(1);
      expect(counts.has(resourceA2)).toBe(false);
    });
  });

  describe('findConflictingWindows (batched recurring-pattern check)', () => {
    function window(resourceId: string, day: number, startHour = 10, endHour = 11) {
      return {
        resourceId,
        startsAt: new Date(Date.UTC(2026, 5, day, startHour)),
        endsAt: new Date(Date.UTC(2026, 5, day, endHour)),
      };
    }

    it('returns exactly the input windows that overlap, in input order, from one query', async () => {
      const lineId = await seedBookingLine(TENANT_A);
      const busy = window(resourceA, 15);
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineId,
          [candidate(resourceA, busy.startsAt, busy.endsAt)],
          'COMMITTED',
          null,
        ),
      );
      const windows = [
        window(resourceA, 8),
        busy,
        window(resourceA2, 15),
        window(resourceA, 22),
        window(resourceA, 15, 10, 12),
      ];

      const conflicting = await txManager.run(() => repo.findConflictingWindows(TENANT_A, windows));

      expect(conflicting).toEqual([windows[1], windows[4]]);
    });

    it('ignores REQUESTED rows and touching windows, and honors excludeBookingLineIds', async () => {
      const requestedLine = await seedBookingLine(TENANT_A);
      const committedLine = await seedBookingLine(TENANT_A);
      const requested = window(resourceA, 16);
      const committed = window(resourceA, 17);
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          requestedLine,
          [candidate(resourceA, requested.startsAt, requested.endsAt)],
          'REQUESTED',
          null,
        ),
      );
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          committedLine,
          [candidate(resourceA, committed.startsAt, committed.endsAt)],
          'COMMITTED',
          null,
        ),
      );
      const touching = window(resourceA, 17, 11, 12);

      const withoutExclusion = await txManager.run(() =>
        repo.findConflictingWindows(TENANT_A, [requested, committed, touching]),
      );
      const withExclusion = await txManager.run(() =>
        repo.findConflictingWindows(TENANT_A, [requested, committed, touching], [committedLine]),
      );

      expect(withoutExclusion).toEqual([committed]);
      expect(withExclusion).toEqual([]);
    });

    it("never reports another tenant's occupancy as a conflict", async () => {
      const lineId = await seedBookingLine(TENANT_A);
      const busy = window(resourceA, 18);
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineId,
          [candidate(resourceA, busy.startsAt, busy.endsAt)],
          'COMMITTED',
          null,
        ),
      );

      const conflicting = await txManager.run(() => repo.findConflictingWindows(TENANT_B, [busy]));

      expect(conflicting).toEqual([]);
    });

    it('returns [] for an empty window list without querying', async () => {
      await expect(repo.findConflictingWindows(TENANT_A, [])).resolves.toEqual([]);
    });
  });

  describe('findAssignmentsByBookingLines (approval/reschedule replay, M23-S01)', () => {
    it('returns every assignment row for the given booking lines, scoped by tenant', async () => {
      const lineId = await seedBookingLine(TENANT_A);
      const otherTenantLineId = await seedBookingLine(TENANT_B);
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          lineId,
          [
            candidate(
              resourceA,
              new Date('2026-06-12T10:00:00.000Z'),
              new Date('2026-06-12T11:00:00.000Z'),
            ),
          ],
          'COMMITTED',
          null,
        ),
      );
      await txManager.run(() =>
        repo.assign(
          TENANT_B,
          otherTenantLineId,
          [
            candidate(
              resourceB,
              new Date('2026-06-12T10:00:00.000Z'),
              new Date('2026-06-12T11:00:00.000Z'),
            ),
          ],
          'COMMITTED',
          null,
        ),
      );

      const assignments = await txManager.run(() =>
        repo.findAssignmentsByBookingLines(TENANT_A, [lineId, otherTenantLineId]),
      );

      expect(assignments).toHaveLength(1);
      expect(assignments[0]).toMatchObject({
        bookingLineId: lineId,
        resourceId: resourceA,
        resourceType: ResourceType.LOCATION,
        legIndex: null,
      });
    });

    it('returns [] for an empty bookingLineIds array without querying', async () => {
      const assignments = await txManager.run(() =>
        repo.findAssignmentsByBookingLines(TENANT_A, []),
      );
      expect(assignments).toEqual([]);
    });
  });

  describe('worklist reads (M23-S08)', () => {
    async function seedBookingWithLine(
      tenantId: string,
    ): Promise<{ bookingId: string; lineId: string }> {
      const service = new ServiceEntityBuilder().withTenantId(tenantId).build();
      await dataSource.getRepository(ServiceEntity).save(service);
      const booking = new BookingEntityBuilder().withTenantId(tenantId).build();
      await dataSource.getRepository(BookingEntity).save(booking);
      const line = new BookingLineEntityBuilder()
        .withTenantId(tenantId)
        .withBookingId(booking.id)
        .withServiceId(service.id)
        .build();
      await dataSource.getRepository(BookingLineEntity).save(line);
      return { bookingId: booking.id, lineId: line.lineId };
    }

    const at = (hours: number) => new Date(Date.UTC(2030, 0, 1, hours));

    describe('findFutureBookingImpactsByResource', () => {
      it('returns the live rows on the resource that end after the cut-off, with the owning booking', async () => {
        const past = await seedBookingWithLine(TENANT_A);
        const future = await seedBookingWithLine(TENANT_A);
        const requested = await seedBookingWithLine(TENANT_A);
        await txManager.run(async () => {
          await repo.assign(
            TENANT_A,
            past.lineId,
            [candidate(resourceA, at(8), at(9))],
            'COMMITTED',
            null,
          );
          await repo.assign(
            TENANT_A,
            future.lineId,
            [candidate(resourceA, at(12), at(13))],
            'COMMITTED',
            null,
          );
          await repo.assign(
            TENANT_A,
            requested.lineId,
            [candidate(resourceA, at(15), at(16))],
            'REQUESTED',
            null,
          );
        });

        const impacts = await txManager.run(() =>
          repo.findFutureBookingImpactsByResource(TENANT_A, resourceA, at(10)),
        );

        expect(impacts).toEqual([
          {
            bookingId: future.bookingId,
            bookingLineId: future.lineId,
            resourceType: ResourceType.LOCATION,
            requirementId: null,
            legIndex: null,
            startsAt: at(12),
            endsAt: at(13),
          },
        ]);
      });

      it('includes a HOLD row and orders by start time', async () => {
        const later = await seedBookingWithLine(TENANT_A);
        const sooner = await seedBookingWithLine(TENANT_A);
        await txManager.run(async () => {
          await repo.assign(
            TENANT_A,
            later.lineId,
            [candidate(resourceA, at(14), at(15))],
            'COMMITTED',
            null,
          );
          await repo.assign(
            TENANT_A,
            sooner.lineId,
            [candidate(resourceA, at(11), at(12))],
            'HOLD',
            new Date(Date.now() + 3_600_000),
          );
        });

        const impacts = await txManager.run(() =>
          repo.findFutureBookingImpactsByResource(TENANT_A, resourceA, at(0)),
        );

        expect(impacts.map((i) => i.bookingId)).toEqual([sooner.bookingId, later.bookingId]);
      });

      it("never returns another resource's or another tenant's rows", async () => {
        const mine = await seedBookingWithLine(TENANT_A);
        const other = await seedBookingWithLine(TENANT_A);
        const foreign = await seedBookingWithLine(TENANT_B);
        await txManager.run(async () => {
          await repo.assign(
            TENANT_A,
            mine.lineId,
            [candidate(resourceA, at(12), at(13))],
            'COMMITTED',
            null,
          );
          await repo.assign(
            TENANT_A,
            other.lineId,
            [candidate(resourceA2, at(12), at(13), { resourceType: ResourceType.EQUIPMENT })],
            'COMMITTED',
            null,
          );
          await repo.assign(
            TENANT_B,
            foreign.lineId,
            [candidate(resourceB, at(12), at(13))],
            'COMMITTED',
            null,
          );
        });

        const impacts = await txManager.run(() =>
          repo.findFutureBookingImpactsByResource(TENANT_A, resourceA, at(0)),
        );

        expect(impacts.map((i) => i.bookingId)).toEqual([mine.bookingId]);
        await expect(
          txManager.run(() => repo.findFutureBookingImpactsByResource(TENANT_B, resourceA, at(0))),
        ).resolves.toEqual([]);
      });
    });

    describe('findOccupancyByBookingLines', () => {
      it('returns each live row with everything needed to recreate it elsewhere', async () => {
        const { lineId } = await seedBookingWithLine(TENANT_A);
        await txManager.run(() =>
          repo.assign(
            TENANT_A,
            lineId,
            [
              candidate(resourceA, at(12), at(13), { resourceName: 'Unidade' }),
              candidate(resourceA2, at(12), at(13), {
                resourceType: ResourceType.EQUIPMENT,
                resourceName: 'Projetor',
                requirementId: null,
                quantityPosition: 1,
              }),
            ],
            'COMMITTED',
            null,
          ),
        );

        const rows = await txManager.run(() =>
          repo.findOccupancyByBookingLines(TENANT_A, [lineId]),
        );

        expect(rows).toHaveLength(2);
        expect(rows.find((r) => r.resourceId === resourceA)).toEqual({
          bookingLineId: lineId,
          resourceId: resourceA,
          resourceType: ResourceType.LOCATION,
          resourceName: 'Unidade',
          requirementId: null,
          legIndex: null,
          quantityPosition: null,
          startsAt: at(12),
          endsAt: at(13),
          lockState: 'COMMITTED',
          holdExpiresAt: null,
          gapMinutes: null,
          gapSource: null,
        });
        expect(rows.find((r) => r.resourceId === resourceA2)).toMatchObject({
          resourceName: 'Projetor',
          requirementId: null,
          quantityPosition: 1,
        });
      });

      it('keeps a HOLD row’s expiry, scopes by tenant, and is empty for no lines', async () => {
        const mine = await seedBookingWithLine(TENANT_A);
        const foreign = await seedBookingWithLine(TENANT_B);
        const expiresAt = new Date(Date.now() + 3_600_000);
        await txManager.run(async () => {
          await repo.assign(
            TENANT_A,
            mine.lineId,
            [candidate(resourceA, at(12), at(13))],
            'HOLD',
            expiresAt,
          );
          await repo.assign(
            TENANT_B,
            foreign.lineId,
            [candidate(resourceB, at(12), at(13))],
            'COMMITTED',
            null,
          );
        });

        const rows = await txManager.run(() =>
          repo.findOccupancyByBookingLines(TENANT_A, [mine.lineId, foreign.lineId]),
        );

        expect(rows).toHaveLength(1);
        expect(rows[0].lockState).toBe('HOLD');
        expect(rows[0].holdExpiresAt?.getTime()).toBe(expiresAt.getTime());
        await expect(
          txManager.run(() => repo.findOccupancyByBookingLines(TENANT_A, [])),
        ).resolves.toEqual([]);
      });
    });
  });

  describe('assignMany and findActiveWindows (a recurring term in bulk)', () => {
    const day = (n: number, hour: number) => new Date(Date.UTC(2026, 6, n, hour));

    it('assigns a whole batch of new lines in one call, one assignment and occupancy row each', async () => {
      const lines = [
        await seedBookingLine(TENANT_A),
        await seedBookingLine(TENANT_A),
        await seedBookingLine(TENANT_A),
      ];

      await txManager.run(() =>
        repo.assignMany(
          TENANT_A,
          lines.map((bookingLineId, index) => ({
            bookingLineId,
            candidates: [candidate(resourceA, day(index + 1, 10), day(index + 1, 11))],
          })),
          'COMMITTED',
          null,
        ),
      );

      const assignments = await dataSource
        .getRepository(BookingLineResourceAssignmentEntity)
        .find({ where: { tenantId: TENANT_A } });
      const occupancy = await dataSource
        .getRepository(ResourceOccupancyEntity)
        .find({ where: { tenantId: TENANT_A } });
      expect(assignments.map((a) => a.bookingLineId).sort()).toEqual([...lines].sort());
      expect(occupancy).toHaveLength(3);
      expect(occupancy.every((o) => o.lockState === 'COMMITTED' && o.holdExpiresAt === null)).toBe(
        true,
      );
      const assignmentIds = new Set(assignments.map((a) => a.id));
      expect(occupancy.every((o) => assignmentIds.has(o.bookingLineResourceAssignmentId!))).toBe(
        true,
      );
    });

    it('does nothing for an empty batch', async () => {
      await txManager.run(() => repo.assignMany(TENANT_A, [], 'COMMITTED', null));

      expect(
        await dataSource
          .getRepository(ResourceOccupancyEntity)
          .count({ where: { tenantId: TENANT_A } }),
      ).toBe(0);
    });

    it('fails the whole batch with BookingSlotUnavailableError when one window is taken', async () => {
      const taken = await seedBookingLine(TENANT_A);
      await txManager.run(() =>
        repo.assign(
          TENANT_A,
          taken,
          [candidate(resourceA, day(2, 10), day(2, 11))],
          'COMMITTED',
          null,
        ),
      );
      const first = await seedBookingLine(TENANT_A);
      const second = await seedBookingLine(TENANT_A);

      await expect(
        txManager.run(() =>
          repo.assignMany(
            TENANT_A,
            [
              { bookingLineId: first, candidates: [candidate(resourceA, day(1, 10), day(1, 11))] },
              { bookingLineId: second, candidates: [candidate(resourceA, day(2, 10), day(2, 11))] },
            ],
            'COMMITTED',
            null,
          ),
        ),
      ).rejects.toBeInstanceOf(BookingSlotUnavailableError);
      expect(
        await dataSource
          .getRepository(ResourceOccupancyEntity)
          .count({ where: { tenantId: TENANT_A } }),
      ).toBe(1);
    });

    it('findActiveWindows returns only HOLD and COMMITTED windows of the given resources inside the range', async () => {
      const lines = [
        await seedBookingLine(TENANT_A),
        await seedBookingLine(TENANT_A),
        await seedBookingLine(TENANT_A),
        await seedBookingLine(TENANT_A),
      ];
      await txManager.run(async () => {
        await repo.assign(
          TENANT_A,
          lines[0],
          [candidate(resourceA, day(1, 10), day(1, 11))],
          'COMMITTED',
          null,
        );
        await repo.assign(
          TENANT_A,
          lines[1],
          [candidate(resourceA, day(2, 10), day(2, 11))],
          'HOLD',
          day(30, 0),
        );
        await repo.assign(
          TENANT_A,
          lines[2],
          [candidate(resourceA, day(3, 10), day(3, 11))],
          'REQUESTED',
          null,
        );
        await repo.assign(
          TENANT_A,
          lines[3],
          [candidate(resourceA, day(20, 10), day(20, 11))],
          'COMMITTED',
          null,
        );
      });

      const windows = await txManager.run(() =>
        repo.findActiveWindows(TENANT_A, [resourceA], day(1, 0), day(10, 0)),
      );

      expect(windows.map((w) => w.startsAt.getTime()).sort()).toEqual([
        day(1, 10).getTime(),
        day(2, 10).getTime(),
      ]);
      expect(windows.every((w) => w.resourceId === resourceA)).toBe(true);
    });

    it('findActiveWindows never returns another tenant or another resource, and handles no resources', async () => {
      const mine = await seedBookingLine(TENANT_A);
      const foreign = await seedBookingLine(TENANT_B);
      await txManager.run(async () => {
        await repo.assign(
          TENANT_A,
          mine,
          [candidate(resourceA2, day(1, 10), day(1, 11), { resourceType: ResourceType.EQUIPMENT })],
          'COMMITTED',
          null,
        );
        await repo.assign(
          TENANT_B,
          foreign,
          [candidate(resourceB, day(1, 10), day(1, 11))],
          'COMMITTED',
          null,
        );
      });

      const windows = await txManager.run(() =>
        repo.findActiveWindows(TENANT_A, [resourceA, resourceB], day(1, 0), day(2, 0)),
      );

      expect(windows).toEqual([]);
      await expect(
        txManager.run(() => repo.findActiveWindows(TENANT_A, [], day(1, 0), day(2, 0))),
      ).resolves.toEqual([]);
    });
  });
});
