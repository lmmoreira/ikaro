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
import { InMemoryLoyaltyTenantEraserRepository } from '../../../../test/repositories/loyalty/in-memory-loyalty-tenant-eraser.repository';
import { LOYALTY_PURGE_TABLES } from '../../domain/loyalty-purge-tables';
import {
  LOYALTY_VERIFY_MAX_PASSES,
  PurgeLoyaltyTenantDataUseCase,
} from './purge-loyalty-tenant-data.use-case';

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
  const eraser = new InMemoryLoyaltyTenantEraserRepository();
  const useCase = new PurgeLoyaltyTenantDataUseCase(work, eraser);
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
  LOYALTY_PURGE_TABLES.reduce((sum, table) => sum + world.eraser.count(tenantId, table), 0);

const seedEveryTable = (world: World, tenantId: string, count: number): void => {
  for (const table of LOYALTY_PURGE_TABLES) world.eraser.seed(tenantId, table, count);
};

/** What a driver raises for a foreign key violation: the SQLSTATE and the constraint's name. */
const fkViolation = (constraint: string): Error =>
  Object.assign(new Error('violates foreign key constraint'), { code: '23503', constraint });

const EXPIRY_LOG_FK = 'FK_balance_expiry_log_entry';

describe('PurgeLoyaltyTenantDataUseCase', () => {
  it('walks the tables log, redemptions, entries, balances and loops each to zero, with counts per table', async () => {
    const world = build();
    const tenantId = uuidv7();
    seedEveryTable(world, tenantId, 3);

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect([...new Set(world.eraser.erasureLog)]).toEqual([
      'balance_expiry_log',
      'loyalty_redemptions',
      'loyalty_entries',
      'loyalty_balances',
    ]);
    expect(rowsLeft(world, tenantId)).toBe(0);
    const [completion] = completions(world);
    expect(completion.data).toMatchObject({ participant: 'LOYALTY', purgeJobId: JOB_ID });
    expect(completion.data.counts).toEqual({
      balance_expiry_log: 3,
      loyalty_redemptions: 3,
      loyalty_entries: 3,
      loyalty_balances: 3,
    });
    expect(completion.correlationId).toBe('corr-1');
  });

  it('erases a table larger than one batch in several batches', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'loyalty_entries', PURGE_BATCH_SIZE * 2 + 5);

    await world.useCase.execute(input(tenantId));

    expect(world.eraser.erasureLog.filter((table) => table === 'loyalty_entries')).toHaveLength(4);
    expect(completions(world)[0].data.counts).toMatchObject({
      loyalty_entries: PURGE_BATCH_SIZE * 2 + 5,
    });
  });

  it("leaves another tenant's rows untouched", async () => {
    const world = build();
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    seedEveryTable(world, tenantA, 2);
    seedEveryTable(world, tenantB, 4);

    await world.useCase.execute(input(tenantA));

    expect(rowsLeft(world, tenantB)).toBe(16);
  });

  it('deletes a row that appears after its table was emptied and repeats until every table is empty', async () => {
    const world = build();
    const tenantId = uuidv7();
    seedEveryTable(world, tenantId, 1);
    let lateWritten = false;
    world.eraser.afterBatch = (table, deleted) => {
      // After the empty batch that ends the log's loop, a log row lands: only the verification
      // pass can still find it.
      if (!lateWritten && table === 'balance_expiry_log' && deleted === 0) {
        lateWritten = true;
        world.eraser.seed(tenantId, table, 1);
      }
    };

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(rowsLeft(world, tenantId)).toBe(0);
    expect(completions(world)[0].data.counts).toMatchObject({ balance_expiry_log: 2 });
  });

  it('fails after the verification pass cap when rows keep appearing', async () => {
    const world = build();
    const tenantId = uuidv7();
    let passes = 0;
    world.eraser.afterBatch = (table, deleted) => {
      // The last table's empty batch ends every pass; a late balance follows it each time.
      if (table === 'loyalty_balances' && deleted === 0) {
        passes++;
        world.eraser.seed(tenantId, table, 1);
      }
    };

    const failure = await world.useCase.execute(input(tenantId)).catch((err: unknown) => err);

    // The use case's own cap, not the batch eraser's: the error names the number of passes.
    expect(failure).toBeInstanceOf(TenantPurgeEraserExhaustedError);
    expect((failure as TenantPurgeEraserExhaustedError).maxPasses).toBe(LOYALTY_VERIFY_MAX_PASSES);
    expect(passes).toBe(LOYALTY_VERIFY_MAX_PASSES);
    expect(completions(world)).toEqual([]);
  });

  it('replays the original counts for a completed job and deletes nothing more', async () => {
    const world = build();
    const tenantId = uuidv7();
    seedEveryTable(world, tenantId, 3);
    await world.useCase.execute(input(tenantId));
    const callsAfterFirst = world.eraser.erasureLog.length;
    // A row written after completion must survive a redelivery: the replay never erases.
    world.eraser.seed(tenantId, 'loyalty_balances', 1);

    const second = await world.useCase.execute(input(tenantId));

    expect(second).toEqual({ status: 'REPLAYED' });
    expect(world.eraser.erasureLog).toHaveLength(callsAfterFirst);
    expect(world.eraser.count(tenantId, 'loyalty_balances')).toBe(1);
    const published = completions(world);
    expect(published).toHaveLength(2);
    expect(published[1].data.counts).toEqual(published[0].data.counts);
    expect(published[1].eventId).not.toBe(published[0].eventId);
  });

  it('propagates a failure and a rerun resumes and completes with the original total', async () => {
    const world = build();
    const tenantId = uuidv7();
    seedEveryTable(world, tenantId, 4);
    const boom = new Error('connection reset');
    world.eraser.failOnce = { table: 'loyalty_entries', error: boom };

    await expect(world.useCase.execute(input(tenantId))).rejects.toBe(boom);

    expect(world.eraser.count(tenantId, 'loyalty_entries')).toBe(4);
    expect(completions(world)).toEqual([]);

    const second = await world.useCase.execute(input(tenantId));

    expect(second).toEqual({ status: 'COMPLETED' });
    expect(rowsLeft(world, tenantId)).toBe(0);
    expect(completions(world)[0].data.counts).toMatchObject({
      balance_expiry_log: 4,
      loyalty_entries: 4,
    });
  });

  it('continues when the delivery time budget is spent and finishes on the next delivery', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'loyalty_entries', PURGE_BATCH_SIZE + 1);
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

  it("publishes nothing but the kit's completion envelope: no PointsExpired, no LoyaltyRedeemed", async () => {
    const world = build();
    const tenantId = uuidv7();
    seedEveryTable(world, tenantId, 2);

    await world.useCase.execute(input(tenantId));

    expect(world.outbox.published.map((event) => event.constructor.name)).toEqual([
      'TenantPurgeContextCompleted',
    ]);
  });

  describe('a late expiry-log row (an expiry run that overlapped the purge request)', () => {
    it('starts another pass from the log when deleting the entries hits FK_balance_expiry_log_entry', async () => {
      const world = build();
      const tenantId = uuidv7();
      seedEveryTable(world, tenantId, 2);
      world.eraser.failOnce = { table: 'loyalty_entries', error: fkViolation(EXPIRY_LOG_FK) };

      const result = await world.useCase.execute(input(tenantId));

      expect(result).toEqual({ status: 'COMPLETED' });
      expect(rowsLeft(world, tenantId)).toBe(0);
      // The log is walked again after the failed entries batch: that is the retry.
      const walked = world.eraser.erasureLog;
      expect(
        walked.indexOf('balance_expiry_log', walked.indexOf('loyalty_entries')),
      ).toBeGreaterThan(-1);
      expect(completions(world)[0].data.counts).toMatchObject({ loyalty_entries: 2 });
    });

    it('is capped: a conflict that never clears ends as the kit exhausted error, not a permanent failure', async () => {
      const world = build();
      const tenantId = uuidv7();
      seedEveryTable(world, tenantId, 1);
      world.eraser.failAlways = { table: 'loyalty_entries', error: fkViolation(EXPIRY_LOG_FK) };

      const failure = await world.useCase.execute(input(tenantId)).catch((err: unknown) => err);

      expect(failure).toBeInstanceOf(TenantPurgeEraserExhaustedError);
      expect((failure as TenantPurgeEraserExhaustedError).maxPasses).toBe(
        LOYALTY_VERIFY_MAX_PASSES,
      );
      expect(world.eraser.erasureLog.filter((table) => table === 'loyalty_entries')).toHaveLength(
        LOYALTY_VERIFY_MAX_PASSES,
      );
      expect(completions(world)).toEqual([]);
    });

    it('rethrows a foreign key violation of another constraint unchanged (negative guarantee)', async () => {
      const world = build();
      const tenantId = uuidv7();
      seedEveryTable(world, tenantId, 1);
      const other = fkViolation('FK_something_else');
      world.eraser.failOnce = { table: 'loyalty_entries', error: other };

      await expect(world.useCase.execute(input(tenantId))).rejects.toBe(other);

      expect(world.eraser.erasureLog.filter((table) => table === 'loyalty_entries')).toHaveLength(
        1,
      );
    });

    it('rethrows the expiry-log constraint failing on another table unchanged (negative guarantee)', async () => {
      const world = build();
      const tenantId = uuidv7();
      seedEveryTable(world, tenantId, 1);
      const elsewhere = fkViolation(EXPIRY_LOG_FK);
      world.eraser.failOnce = { table: 'loyalty_redemptions', error: elsewhere };

      await expect(world.useCase.execute(input(tenantId))).rejects.toBe(elsewhere);
    });
  });
});
