import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { OutboxPublisher } from '../../../../shared/infrastructure/outbox/outbox-publisher';
import { OutboxRelayService } from '../../../../shared/infrastructure/outbox/outbox-relay.service';
import { OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  IOutboxRepository,
  OUTBOX_REPOSITORY,
} from '../../../../shared/ports/outbox-repository.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { FailingOnceOutboxPublisher } from '../../../../test/infrastructure/failing-once-outbox-publisher';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { databaseNow, waitForBlockedLock } from '../../../../test/utils/booking-lock-race-world';
import { PurgeInProgressError, PurgeNotAllowedError } from '../../domain/errors/purge.errors';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { TenantPurgeJobEntity } from '../../infrastructure/entities/tenant-purge-job.entity';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { RequestTenantPurgeUseCase } from './request-tenant-purge.use-case';

const HOUR_MS = 60 * 60 * 1000;

// Locks B-R1 and B-Q1 (docs/LOCK_CATALOG.md): the admission reads the subscription under its row
// lock, so a concurrent request, exemption or payment is ordered against it; the one-open-job
// unique index is the backstop for a second job.
interface OutboxRow {
  readonly event_name: string;
  readonly tenant_id: string;
  readonly payload: { readonly data: unknown };
}

describe('RequestTenantPurgeUseCase (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: RequestTenantPurgeUseCase;
  let txManager: ITransactionManager;
  let subscriptions: ISubscriptionRepository;
  const outbox = new FailingOnceOutboxPublisher();
  const tenants: string[] = [];

  const seed = async (suspendedHoursAgo = 48): Promise<string> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    await ds.getRepository(SubscriptionEntity).insert(
      new SubscriptionEntityBuilder()
        .withTenantId(tenantId)
        .withSuspension('NON_PAYMENT', new Date(Date.now() - suspendedHoursAgo * HOUR_MS))
        .build(),
    );
    return tenantId;
  };
  const request = (tenantId: string) =>
    useCase.execute({ tenantId, reason: 'OPERATOR_REQUEST', correlationId: 'corr-request' });
  const outboxRows = (tenantId: string): Promise<OutboxRow[]> =>
    ds.query(
      `SELECT "event_name", "tenant_id", "payload" FROM "shared"."outbox" WHERE "tenant_id" = $1 ORDER BY "created_at", "id"`,
      [tenantId],
    );
  const jobsOf = (tenantId: string) => ds.getRepository(TenantPurgeJobEntity).findBy({ tenantId });
  const purgeRequestedAt = async (tenantId: string): Promise<Date | null> =>
    (await ds.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId })).purgeRequestedAt;

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp({
      overrideProviders: [{ provide: OUTBOX_PUBLISHER, useValue: outbox }],
    }));
    // The app's own repository, relay and config, so the row is written in the caller's
    // transaction exactly as in production; only the failure injection wraps it.
    outbox.delegate = new OutboxPublisher(
      app.get<IOutboxRepository>(OUTBOX_REPOSITORY, { strict: false }),
      app.get(OutboxRelayService, { strict: false }),
      app.get(ConfigService),
    );
    useCase = app.get(RequestTenantPurgeUseCase);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    subscriptions = app.get<ISubscriptionRepository>(SUBSCRIPTION_REPOSITORY);
  });

  afterAll(async () => {
    // Inline dispatch is on, as in the app: the audit-log consumer claimed these events in the inbox.
    await ds.query(
      `DELETE FROM "shared"."inbox" WHERE "event_id" IN (SELECT "id" FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[]))`,
      [tenants],
    );
    await ds.query(`DELETE FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[])`, [tenants]);
    await ds.query(`DELETE FROM "billing"."tenant_purge_steps" WHERE "tenant_id" = ANY($1)`, [
      tenants,
    ]);
    await ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1)`, [
      tenants,
    ]);
    await ds.query(`DELETE FROM "billing"."subscription_items" WHERE "tenant_id" = ANY($1)`, [
      tenants,
    ]);
    await ds.query(`DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1)`, [tenants]);
    await app.close();
  });

  it('commits the REQUESTED job, purge_requested_at and TenantPurgeRequested together, for the requested tenant only', async () => {
    const tenantId = await seed();
    const bystander = await seed();

    const { purgeJobId, status } = await request(tenantId);

    expect(status).toBe('REQUESTED');
    expect(await jobsOf(tenantId)).toEqual([
      expect.objectContaining({ id: purgeJobId, status: 'REQUESTED', reason: 'OPERATOR_REQUEST' }),
    ]);
    expect(await purgeRequestedAt(tenantId)).not.toBeNull();
    expect(await outboxRows(tenantId)).toEqual([
      expect.objectContaining({
        event_name: 'TenantPurgeRequested',
        tenant_id: tenantId,
        payload: expect.objectContaining({
          data: { purgeJobId, reason: 'OPERATOR_REQUEST' },
        }),
      }),
    ]);
    // Tenant isolation: nothing happened to another tenant.
    expect(await jobsOf(bystander)).toHaveLength(0);
    expect(await purgeRequestedAt(bystander)).toBeNull();
  });

  it('rolls the job and purge_requested_at back when the outbox write fails, and a retry then succeeds from a fresh read', async () => {
    const tenantId = await seed();
    // The outbox row is inserted, then the publish fails: the row must not survive the rollback.
    outbox.failNextPublishAfterInsert();

    await expect(request(tenantId)).rejects.toThrow('failed after the outbox insert');

    expect(await jobsOf(tenantId)).toHaveLength(0);
    expect(await purgeRequestedAt(tenantId)).toBeNull();
    expect(await outboxRows(tenantId)).toHaveLength(0);

    await expect(request(tenantId)).resolves.toMatchObject({ status: 'REQUESTED' });
    expect(await jobsOf(tenantId)).toHaveLength(1);
    expect(await outboxRows(tenantId)).toHaveLength(1);
    expect(await purgeRequestedAt(tenantId)).not.toBeNull();
  });

  it('two concurrent requests admit exactly one job; the other answers PurgeInProgressError (B-R1, B-Q1)', async () => {
    const tenantId = await seed();

    const results = await Promise.allSettled([request(tenantId), request(tenantId)]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(PurgeInProgressError);
    expect(await jobsOf(tenantId)).toHaveLength(1);
    expect(
      (await outboxRows(tenantId)).filter((r) => r.event_name === 'TenantPurgeRequested'),
    ).toHaveLength(1);
  });

  it('parks behind a transaction holding the subscription row and decides on its committed state (made exempt, so refused)', async () => {
    const tenantId = await seed();
    let release!: () => void;
    let signalLocked!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const locked = new Promise<void>((resolve) => (signalLocked = resolve));

    const holder = txManager.run(async () => {
      const subscription = await subscriptions.findByTenantIdForUpdate(tenantId);
      if (subscription === null) throw new Error('seeded subscription missing');
      subscription.setExempt(new Date(), 'holder', 'corr-holder');
      await subscriptions.save(subscription);
      signalLocked();
      await gate;
    });
    await locked;

    const since = await databaseNow(ds);
    const parked = request(tenantId);
    try {
      await waitForBlockedLock(ds, 'row', since);
    } finally {
      release();
      await holder;
    }

    await expect(parked).rejects.toBeInstanceOf(PurgeNotAllowedError);
    expect(await jobsOf(tenantId)).toHaveLength(0);
    expect(await purgeRequestedAt(tenantId)).toBeNull();
    // Only the holder's own reactivation event exists: the refused request published nothing.
    expect((await outboxRows(tenantId)).map((r) => r.event_name)).not.toContain(
      'TenantPurgeRequested',
    );
  });

  it('refuses a tenant suspended less than 24 h with the date it becomes available, and leaves no row behind', async () => {
    const tenantId = await seed(10);

    const error = await request(tenantId).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PurgeNotAllowedError);
    expect((error as PurgeNotAllowedError).availableAt).toBeInstanceOf(Date);
    expect(await jobsOf(tenantId)).toHaveLength(0);
    expect(await purgeRequestedAt(tenantId)).toBeNull();
  });
});
