import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { BatchEraser } from '../../../../shared/purge/batch-eraser';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import {
  PURGE_BATCH_SIZE,
  PURGE_TIME_BUDGET_MS,
} from '../../../../shared/purge/tenant-purge-kit.constants';
import { TenantPurgeCompletionPublisher } from '../../../../shared/purge/tenant-purge-completion.publisher';
import { TenantPurgeEraserExhaustedError } from '../../../../shared/purge/tenant-purge-work.errors';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import { TenantPurgeWorkTransitions } from '../../../../shared/purge/tenant-purge-work.transitions';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTenantPurgeDispatchValidator } from '../../../../test/infrastructure/in-memory-tenant-purge-dispatch-validator';
import { InMemoryTenantPurgeWorkRepository } from '../../../../test/infrastructure/in-memory-tenant-purge-work.repository';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryBookingTenantEraserRepository } from '../../../../test/repositories/booking/in-memory-booking-tenant-eraser.repository';
import { BOOKING_PURGE_TABLES } from '../../domain/booking-purge-tables';
import {
  BOOKING_VERIFY_MAX_PASSES,
  PurgeBookingTenantDataUseCase,
} from './purge-booking-tenant-data.use-case';

function build() {
  const txManager = new InMemoryTransactionManager();
  const outbox = new InMemoryOutboxPublisher(txManager);
  const workRepo = new InMemoryTenantPurgeWorkRepository();
  const clock = new AdvanceableClock(new Date('2026-12-01T10:00:00.000Z'));
  const transitions = new TenantPurgeWorkTransitions(
    txManager,
    workRepo,
    clock,
    outbox,
    new TenantPurgeCompletionPublisher(outbox),
  );
  const work = new TenantPurgeWorkService(
    new InMemoryTenantPurgeDispatchValidator(),
    txManager,
    workRepo,
    clock,
    transitions,
    new BatchEraser(),
  );
  const eraser = new InMemoryBookingTenantEraserRepository();
  const useCase = new PurgeBookingTenantDataUseCase(work, eraser);
  return { useCase, eraser, workRepo, outbox, clock };
}

type World = ReturnType<typeof build>;

const JOB_ID = 'job-1';
const input = (tenantId: string) => ({
  tenantId,
  purgeJobId: JOB_ID,
  correlationId: 'corr-1',
  reason: 'OPERATOR_REQUEST' as const,
});

const completions = (world: World): TenantPurgeContextCompleted[] =>
  world.outbox.published.filter(
    (event): event is TenantPurgeContextCompleted => event instanceof TenantPurgeContextCompleted,
  );

const rowsLeft = (world: World, tenantId: string): number =>
  BOOKING_PURGE_TABLES.reduce((sum, table) => sum + world.eraser.count(tenantId, table), 0);

describe('PurgeBookingTenantDataUseCase', () => {
  it('walks the 23 tables in the declared order and loops each to zero, with counts per table', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'bookings', 3);
    world.eraser.seed(tenantId, 'resource_occupancy', 2);
    world.eraser.seed(tenantId, 'resources', 1);

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect([...new Set(world.eraser.erasureLog)]).toEqual([...BOOKING_PURGE_TABLES]);
    expect(rowsLeft(world, tenantId)).toBe(0);
    const [completion] = completions(world);
    expect(completion.data).toMatchObject({ participant: 'BOOKING', purgeJobId: JOB_ID });
    expect(completion.data.counts).toMatchObject({
      bookings: 3,
      resource_occupancy: 2,
      resources: 1,
    });
    expect(Object.keys(completion.data.counts)).toHaveLength(BOOKING_PURGE_TABLES.length);
    expect(completion.correlationId).toBe('corr-1');
  });

  it('erases a table larger than one batch in several batches', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'bookings', PURGE_BATCH_SIZE * 2 + 5);

    await world.useCase.execute(input(tenantId));

    expect(world.eraser.erasureLog.filter((table) => table === 'bookings')).toHaveLength(4);
    expect(completions(world)[0].data.counts).toMatchObject({ bookings: PURGE_BATCH_SIZE * 2 + 5 });
  });

  it("leaves another tenant's rows untouched", async () => {
    const world = build();
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    world.eraser.seed(tenantA, 'bookings', 2);
    world.eraser.seed(tenantB, 'bookings', 4);
    world.eraser.seed(tenantB, 'services', 1);

    await world.useCase.execute(input(tenantA));

    expect(world.eraser.count(tenantB, 'bookings')).toBe(4);
    expect(world.eraser.count(tenantB, 'services')).toBe(1);
  });

  it('deletes a row that appears after its table was emptied and repeats until every table is empty', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'bookings', 1);
    let lateWritten = false;
    world.eraser.afterBatch = (table) => {
      // The first time the last table reports empty, a booking lands in an earlier one.
      if (
        !lateWritten &&
        table === 'resources' &&
        world.eraser.count(tenantId, 'resources') === 0
      ) {
        lateWritten = true;
        world.eraser.seed(tenantId, 'bookings', 1);
      }
    };

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(rowsLeft(world, tenantId)).toBe(0);
    expect(completions(world)[0].data.counts).toMatchObject({ bookings: 2 });
  });

  it('fails after the verification pass cap when rows keep appearing', async () => {
    const world = build();
    const tenantId = uuidv7();
    let passes = 0;
    world.eraser.afterBatch = (table) => {
      if (table === 'resources' && world.eraser.count(tenantId, 'resources') === 0) {
        passes++;
        world.eraser.seed(tenantId, 'bookings', 1);
      }
    };

    await expect(world.useCase.execute(input(tenantId))).rejects.toThrow(
      TenantPurgeEraserExhaustedError,
    );

    expect(passes).toBe(BOOKING_VERIFY_MAX_PASSES);
    expect(completions(world)).toEqual([]);
  });

  it('replays the original counts for a completed job and deletes nothing more', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'bookings', 3);
    await world.useCase.execute(input(tenantId));
    const callsAfterFirst = world.eraser.erasureLog.length;
    // A row written after completion must survive a redelivery: the replay never erases.
    world.eraser.seed(tenantId, 'bookings', 1);

    const second = await world.useCase.execute(input(tenantId));

    expect(second).toEqual({ status: 'REPLAYED' });
    expect(world.eraser.erasureLog).toHaveLength(callsAfterFirst);
    expect(world.eraser.count(tenantId, 'bookings')).toBe(1);
    const published = completions(world);
    expect(published).toHaveLength(2);
    expect(published[1].data.counts).toEqual(published[0].data.counts);
    expect(published[1].eventId).not.toBe(published[0].eventId);
  });

  it('propagates a failure on the 5th table and a rerun resumes with the earlier tables at zero', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'resource_occupancy', 2);
    world.eraser.seed(tenantId, 'booking_status_transitions', 4);
    world.eraser.seed(tenantId, 'bookings', 1);
    const boom = new Error('connection reset');
    world.eraser.failOnce = { table: BOOKING_PURGE_TABLES[4], error: boom };

    await expect(world.useCase.execute(input(tenantId))).rejects.toBe(boom);

    expect(world.eraser.count(tenantId, 'resource_occupancy')).toBe(0);
    expect(world.eraser.count(tenantId, 'booking_status_transitions')).toBe(4);
    expect(completions(world)).toEqual([]);

    const second = await world.useCase.execute(input(tenantId));

    expect(second).toEqual({ status: 'COMPLETED' });
    expect(rowsLeft(world, tenantId)).toBe(0);
    expect(completions(world)[0].data.counts).toMatchObject({
      resource_occupancy: 2,
      booking_status_transitions: 4,
      bookings: 1,
    });
  });

  it('continues when the delivery time budget is spent and finishes on the next delivery', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'bookings', 2);
    world.eraser.seed(tenantId, 'services', 1);
    let spent = false;
    world.eraser.afterBatch = () => {
      if (!spent) {
        spent = true;
        world.clock.advanceMs(PURGE_TIME_BUDGET_MS + 1);
      }
    };

    const first = await world.useCase.execute(input(tenantId));

    expect(first).toEqual({ status: 'CONTINUED' });
    expect(completions(world)).toEqual([]);

    const second = await world.useCase.execute(input(tenantId));

    expect(second).toEqual({ status: 'COMPLETED' });
    expect(rowsLeft(world, tenantId)).toBe(0);
  });

  it("publishes nothing but the kit's continuation and completion envelopes", async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'bookings', 2);

    await world.useCase.execute(input(tenantId));

    expect(world.outbox.published.map((event) => event.constructor.name)).toEqual([
      'TenantPurgeContextCompleted',
    ]);
  });
});
