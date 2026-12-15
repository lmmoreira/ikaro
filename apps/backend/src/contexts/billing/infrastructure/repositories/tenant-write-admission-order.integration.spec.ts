import { DataSource } from 'typeorm';
import { TenantAdmittedTransaction } from '../../../../shared/application/services/tenant-admitted-transaction.service';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TypeOrmTenantWriteLockAdapter } from '../../../../shared/infrastructure/typeorm-tenant-write-lock.adapter';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/typeorm-transaction-manager';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTenantAccessPort } from '../../../../test/infrastructure/in-memory-tenant-access.port';
import { SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { createTestDataSource } from '../../../../test/test-datasource';
import { databaseNow, waitForBlockedLock } from '../../../../test/utils/booking-lock-race-world';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { TypeOrmSubscriptionRepository } from './typeorm-subscription.repository';

// docs/LOCK_CATALOG.md § 2 (M27-S03c): P-W1 sits above B-R1. A subscription writer takes P-W1
// shared and then B-R1; the purge request (S13 builds it; this is its stand-in) takes P-W1
// exclusive and then B-R1. The same order on both sides means neither can wait for the other while
// holding what the other needs, so the pair never deadlocks, whichever arrives first.
describe('P-W1 then B-R1: the writer and the purge request stand-in (integration)', () => {
  let ds: DataSource;
  let txManager: TypeOrmTransactionManager;
  let lock: TypeOrmTenantWriteLockAdapter;
  let admitted: TenantAdmittedTransaction;
  let subscriptions: TypeOrmSubscriptionRepository;
  const tenants: string[] = [];

  beforeAll(async () => {
    ds = await createTestDataSource();
    txManager = new TypeOrmTransactionManager(ds);
    lock = new TypeOrmTenantWriteLockAdapter();
    admitted = new TenantAdmittedTransaction(txManager, lock, new InMemoryTenantAccessPort());
    subscriptions = new TypeOrmSubscriptionRepository(
      ds.getRepository(SubscriptionEntity),
      new InMemoryOutboxPublisher(),
    );
  });

  afterAll(async () => {
    if (tenants.length > 0) {
      await ds.query(`DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`, [
        tenants,
      ]);
    }
    await ds.destroy();
  });

  const seed = async (): Promise<string> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    await ds
      .getRepository(SubscriptionEntity)
      .insert(new SubscriptionEntityBuilder().withTenantId(tenantId).build());
    return tenantId;
  };

  const purgeStandIn = (tenantId: string) =>
    txManager.run(async () => {
      await lock.lockExclusive(tenantId);
      await subscriptions.findByTenantIdForUpdate(tenantId);
    });

  it('purge_request_stand_in_takes_exclusive_then_B_R1: a writer in flight holding B-R1 is waited for, not deadlocked with', async () => {
    const tenantId = await seed();
    let releaseWriter!: () => void;
    const writerMayFinish = new Promise<void>((resolve) => (releaseWriter = resolve));
    let writerHoldsBR1!: () => void;
    const holding = new Promise<void>((resolve) => (writerHoldsBR1 = resolve));
    const writer = admitted.run(tenantId, async () => {
      await subscriptions.findByTenantIdForUpdate(tenantId);
      writerHoldsBR1();
      await writerMayFinish;
    });
    await holding;
    try {
      const since = await databaseNow(ds);
      const purge = purgeStandIn(tenantId);
      await Promise.race([
        waitForBlockedLock(ds, 'advisory', since),
        purge.then(() => {
          throw new Error('the purge stand-in ran while a writer held P-W1 shared');
        }),
      ]);

      releaseWriter();
      await expect(writer).resolves.toBeUndefined();
      await expect(purge).resolves.toBeUndefined();
    } finally {
      releaseWriter();
    }
  });

  it('a writer arriving behind the stand-in waits on P-W1 without holding B-R1, so the stand-in is never blocked by it', async () => {
    const tenantId = await seed();
    let finishPurge!: () => void;
    const purgeMayFinish = new Promise<void>((resolve) => (finishPurge = resolve));
    let purgeHolds!: () => void;
    const holding = new Promise<void>((resolve) => (purgeHolds = resolve));
    const purge = txManager.run(async () => {
      await lock.lockExclusive(tenantId);
      await subscriptions.findByTenantIdForUpdate(tenantId);
      purgeHolds();
      await purgeMayFinish;
    });
    await holding;
    try {
      const since = await databaseNow(ds);
      const writer = admitted.run(tenantId, () => subscriptions.findByTenantIdForUpdate(tenantId));
      await Promise.race([
        waitForBlockedLock(ds, 'advisory', since),
        writer.then(() => {
          throw new Error('the writer ran while the purge stand-in held P-W1 exclusive');
        }),
      ]);

      finishPurge();
      await expect(purge).resolves.toBeUndefined();
      await expect(writer).resolves.toBeTruthy();
    } finally {
      finishPurge();
    }
  });
});
