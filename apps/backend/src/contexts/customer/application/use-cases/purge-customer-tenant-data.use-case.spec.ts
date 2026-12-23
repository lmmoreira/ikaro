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
import { InMemoryCustomerTenantEraserRepository } from '../../../../test/repositories/customer/in-memory-customer-tenant-eraser.repository';
import { CUSTOMER_PURGE_TABLES } from '../../domain/customer-purge-tables';
import {
  CUSTOMER_VERIFY_MAX_PASSES,
  PurgeCustomerTenantDataUseCase,
} from './purge-customer-tenant-data.use-case';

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
  const eraser = new InMemoryCustomerTenantEraserRepository();
  const useCase = new PurgeCustomerTenantDataUseCase(work, eraser);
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
  CUSTOMER_PURGE_TABLES.reduce((sum, table) => sum + world.eraser.count(tenantId, table), 0);

describe('PurgeCustomerTenantDataUseCase', () => {
  it('walks the customer tables in the declared order and loops each to zero, with counts per table', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'customers', 3);

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect([...new Set(world.eraser.erasureLog)]).toEqual([...CUSTOMER_PURGE_TABLES]);
    expect(rowsLeft(world, tenantId)).toBe(0);
    const [completion] = completions(world);
    expect(completion.data).toMatchObject({ participant: 'CUSTOMER', purgeJobId: JOB_ID });
    expect(completion.data.counts).toEqual({ customers: 3 });
    expect(completion.correlationId).toBe('corr-1');
  });

  it('erases a table larger than one batch in several batches', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'customers', PURGE_BATCH_SIZE * 2 + 5);

    await world.useCase.execute(input(tenantId));

    expect(world.eraser.erasureLog.filter((table) => table === 'customers')).toHaveLength(4);
    expect(completions(world)[0].data.counts).toEqual({ customers: PURGE_BATCH_SIZE * 2 + 5 });
  });

  it("leaves another tenant's rows untouched", async () => {
    const world = build();
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    world.eraser.seed(tenantA, 'customers', 2);
    world.eraser.seed(tenantB, 'customers', 4);

    await world.useCase.execute(input(tenantA));

    expect(world.eraser.count(tenantB, 'customers')).toBe(4);
  });

  it('deletes a row that appears after its table was emptied and repeats until every table is empty', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'customers', 1);
    let lateWritten = false;
    world.eraser.afterBatch = (table, deleted) => {
      // After the empty batch that ends the table's loop, a customer lands in it: only the
      // verification pass can still find it.
      if (!lateWritten && deleted === 0) {
        lateWritten = true;
        world.eraser.seed(tenantId, table, 1);
      }
    };

    const result = await world.useCase.execute(input(tenantId));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(rowsLeft(world, tenantId)).toBe(0);
    expect(completions(world)[0].data.counts).toEqual({ customers: 2 });
  });

  it('fails after the verification pass cap when rows keep appearing', async () => {
    const world = build();
    const tenantId = uuidv7();
    let passes = 0;
    world.eraser.afterBatch = (table, deleted) => {
      // Every pass ends with one empty batch that a late customer follows.
      if (deleted === 0) {
        passes++;
        world.eraser.seed(tenantId, table, 1);
      }
    };

    const failure = await world.useCase.execute(input(tenantId)).catch((err: unknown) => err);

    // The use case's own cap, not the batch eraser's: the error names the number of passes.
    expect(failure).toBeInstanceOf(TenantPurgeEraserExhaustedError);
    expect((failure as TenantPurgeEraserExhaustedError).maxPasses).toBe(CUSTOMER_VERIFY_MAX_PASSES);
    expect(passes).toBe(CUSTOMER_VERIFY_MAX_PASSES);
    expect(completions(world)).toEqual([]);
  });

  it('replays the original counts for a completed job and deletes nothing more', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'customers', 3);
    await world.useCase.execute(input(tenantId));
    const callsAfterFirst = world.eraser.erasureLog.length;
    // A row written after completion must survive a redelivery: the replay never erases.
    world.eraser.seed(tenantId, 'customers', 1);

    const second = await world.useCase.execute(input(tenantId));

    expect(second).toEqual({ status: 'REPLAYED' });
    expect(world.eraser.erasureLog).toHaveLength(callsAfterFirst);
    expect(world.eraser.count(tenantId, 'customers')).toBe(1);
    const published = completions(world);
    expect(published).toHaveLength(2);
    expect(published[1].data.counts).toEqual(published[0].data.counts);
    expect(published[1].eventId).not.toBe(published[0].eventId);
  });

  it('propagates a failure and a rerun resumes and completes with the original total', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'customers', 4);
    const boom = new Error('connection reset');
    world.eraser.failOnce = { table: 'customers', error: boom };

    await expect(world.useCase.execute(input(tenantId))).rejects.toBe(boom);

    expect(world.eraser.count(tenantId, 'customers')).toBe(4);
    expect(completions(world)).toEqual([]);

    const second = await world.useCase.execute(input(tenantId));

    expect(second).toEqual({ status: 'COMPLETED' });
    expect(rowsLeft(world, tenantId)).toBe(0);
    expect(completions(world)[0].data.counts).toEqual({ customers: 4 });
  });

  it('continues when the delivery time budget is spent and finishes on the next delivery', async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'customers', PURGE_BATCH_SIZE + 1);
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

  it("publishes nothing but the kit's completion envelope", async () => {
    const world = build();
    const tenantId = uuidv7();
    world.eraser.seed(tenantId, 'customers', 2);

    await world.useCase.execute(input(tenantId));

    expect(world.outbox.published.map((event) => event.constructor.name)).toEqual([
      'TenantPurgeContextCompleted',
    ]);
  });
});
