// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { FailingOnceOutboxPublisher } from '../../../../test/infrastructure/failing-once-outbox-publisher';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import {
  databaseNow,
  holdTransaction,
  waitForBlockedLock,
} from '../../../../test/utils/booking-lock-race-world';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { TenantPurgeJobEntity } from '../../infrastructure/entities/tenant-purge-job.entity';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { SweepTenantPurgeUseCase } from './sweep-tenant-purge.use-case';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// UC-132 steps 1 and 2 for one subscription, against Postgres and the Billing module's own wiring:
// the warning mark and its outbox row share one transaction, and the purge request is ordered
// against a reactivation by lock B-R1 (docs/LOCK_CATALOG.md). The job's paging is proved by the
// selector's own integration spec and the job's unit spec; this spec runs the use case per tenant so
// it never touches another suite's rows.
describe('SweepTenantPurgeUseCase (integration): UC-132 and lock B-R1', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: SweepTenantPurgeUseCase;
  let txManager: ITransactionManager;
  let subscriptions: ISubscriptionRepository;
  let outbox: FailingOnceOutboxPublisher;
  const tenants: string[] = [];

  const seed = async (
    configure: (b: SubscriptionEntityBuilder) => SubscriptionEntityBuilder,
  ): Promise<string> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    await ds
      .getRepository(SubscriptionEntity)
      .insert(configure(new SubscriptionEntityBuilder().withTenantId(tenantId)).build());
    return tenantId;
  };
  const sweep = (tenantId: string) => useCase.execute({ tenantId, correlationId: 'corr-sweep' });
  const row = (tenantId: string) =>
    ds.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId });
  const jobsOf = (tenantId: string) => ds.getRepository(TenantPurgeJobEntity).findBy({ tenantId });
  const outboxNames = async (tenantId: string) =>
    (await findOutboxRows(ds, { tenantIds: [tenantId] })).map((r) => r.eventName);
  const ago = (ms: number) => new Date(Date.now() - ms);

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp({ failableOutbox: true }));
    outbox = app.get<FailingOnceOutboxPublisher>(OUTBOX_PUBLISHER);
    useCase = app.get(SweepTenantPurgeUseCase, { strict: false });
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    subscriptions = app.get<ISubscriptionRepository>(SUBSCRIPTION_REPOSITORY);
  });

  afterAll(async () => {
    await deleteOutboxRows(ds, tenants);
    for (const table of [
      'tenant_purge_steps',
      'tenant_purge_jobs',
      'subscription_items',
      'subscriptions',
    ]) {
      await ds.query(`DELETE FROM "billing"."${table}" WHERE "tenant_id" = ANY($1)`, [tenants]);
    }
    await app.close();
  });

  it('commits the warning mark and its TenantPurgeWarning outbox row together, for that tenant only, and a second run adds nothing', async () => {
    const due = await seed((b) => b.withSuspension('NON_PAYMENT', ago(84 * DAY_MS)));
    const bystander = await seed((b) => b.withSuspension('NON_PAYMENT', ago(10 * DAY_MS)));

    expect((await sweep(due)).outcome).toBe('WARNED');
    expect((await sweep(bystander)).outcome).toBe('UNCHANGED');
    expect((await sweep(due)).outcome).toBe('UNCHANGED');

    expect((await row(due)).purgeWarning7SentAt).not.toBeNull();
    expect(await outboxNames(due)).toEqual(['TenantPurgeWarning']);
    expect(await jobsOf(due)).toHaveLength(0);
    // Tenant isolation: nothing happened to the other tenant.
    expect((await row(bystander)).purgeWarning7SentAt).toBeNull();
    expect(await outboxNames(bystander)).toEqual([]);
  });

  it('rolls the mark back when the outbox write fails, and the retry then warns once', async () => {
    const tenantId = await seed((b) => b.withSuspension('NON_PAYMENT', ago(84 * DAY_MS)));
    outbox.failNextPublishAfterInsert();

    await expect(sweep(tenantId)).rejects.toThrow('failed after the outbox insert');

    expect((await row(tenantId)).purgeWarning7SentAt).toBeNull();
    expect(await outboxNames(tenantId)).toEqual([]);
    expect((await sweep(tenantId)).outcome).toBe('WARNED');
    expect(await outboxNames(tenantId)).toEqual(['TenantPurgeWarning']);
  });

  it('requests the purge for a warned tenant whose seven days have passed, with the job, the mark and TenantPurgeRequested together', async () => {
    const tenantId = await seed((b) =>
      b.withSuspension('NON_PAYMENT', ago(100 * DAY_MS)).withPurgeWarnedAt(ago(8 * DAY_MS)),
    );

    expect((await sweep(tenantId)).outcome).toBe('PURGE_REQUESTED');

    expect((await row(tenantId)).purgeRequestedAt).not.toBeNull();
    expect(await jobsOf(tenantId)).toEqual([
      expect.objectContaining({ reason: 'SUSPENSION_AGE', status: 'REQUESTED' }),
    ]);
    expect(await outboxNames(tenantId)).toEqual(['TenantPurgeRequested']);
    // Never selected twice: the next run leaves it alone.
    expect((await sweep(tenantId)).outcome).toBe('UNCHANGED');
    expect(await jobsOf(tenantId)).toHaveLength(1);
  });

  it('a purge that waits on the row lock reads the reactivation committed meanwhile and is skipped (deterministic B-R1 case)', async () => {
    const tenantId = await seed((b) =>
      b.withSuspension('OPERATOR', ago(100 * DAY_MS)).withPurgeWarnedAt(ago(8 * DAY_MS)),
    );
    // The holder lifts the suspension: it takes the row lock and commits last.
    const holder = await holdTransaction({ txManager }, async () => {
      const locked = await subscriptions.findByTenantIdForUpdate(tenantId);
      locked!.unsuspendOperator(new Date(), 'corr-holder', null);
      await subscriptions.save(locked!);
    });
    const since = await databaseNow(ds);
    let sweeping: Promise<unknown> = Promise.resolve();
    let outcome: unknown;
    try {
      sweeping = sweep(tenantId);
      await waitForBlockedLock(ds, 'row', since);
    } finally {
      await holder.release();
      outcome = await sweeping;
    }

    expect(outcome).toEqual({ outcome: 'NOT_ADMITTED' });
    expect((await row(tenantId)).status).not.toBe('SUSPENDED');
    expect(await jobsOf(tenantId)).toHaveLength(0);
  });

  it('a discarded tenant that paid and was reactivated while the purge waited on the lock is not purged', async () => {
    const tenantId = await seed((b) =>
      b.withSuspension('SELF_DISCARD', ago(30 * HOUR_MS)).withHasEverPaid(false),
    );
    const holder = await holdTransaction({ txManager }, async () => {
      const locked = await subscriptions.findByTenantIdForUpdate(tenantId);
      locked!.reactivateOnPayment(new Date(), new Date(), 'corr-holder', null);
      await subscriptions.save(locked!);
    });
    const since = await databaseNow(ds);
    let sweeping: Promise<unknown> = Promise.resolve();
    let outcome: unknown;
    try {
      sweeping = sweep(tenantId);
      await waitForBlockedLock(ds, 'row', since);
    } finally {
      await holder.release();
      outcome = await sweeping;
    }

    expect(outcome).toEqual({ outcome: 'NOT_ADMITTED' });
    const after = await row(tenantId);
    expect(after.status).not.toBe('SUSPENDED');
    expect(after.purgeRequestedAt).toBeNull();
    expect(await jobsOf(tenantId)).toHaveLength(0);
  });
});
