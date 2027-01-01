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
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { FailingOnceOutboxPublisher } from '../../../../test/infrastructure/failing-once-outbox-publisher';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';
import { databaseNow, waitForBlockedLock } from '../../../../test/utils/booking-lock-race-world';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';
import {
  PurgeInProgressError,
  PurgeNotAllowedError,
  SlugConfirmationMismatchError,
} from '../../domain/errors/purge.errors';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { OperatorAuditEntity } from '../../infrastructure/entities/operator-audit.entity';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { TenantPurgeJobEntity } from '../../infrastructure/entities/tenant-purge-job.entity';
import {
  IOperatorAuditRepository,
  OPERATOR_AUDIT_REPOSITORY,
} from '../ports/operator-audit-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { OperatorDeleteTenantUseCase } from './operator-delete-tenant.use-case';

const HOUR_MS = 60 * 60 * 1000;
const OPERATOR = '0192f5a0-0000-7000-8000-0000000000a1';

// Locks B-R1 and B-Q1 (docs/LOCK_CATALOG.md): the admission reads the subscription under its row
// lock, so a concurrent request, exemption or payment is ordered against it; the one-open-job
// unique index is the backstop for a second job.
describe('OperatorDeleteTenantUseCase (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: OperatorDeleteTenantUseCase;
  let audits: IOperatorAuditRepository;
  let txManager: ITransactionManager;
  let subscriptions: ISubscriptionRepository;
  let outbox: FailingOnceOutboxPublisher;
  const tenants: string[] = [];

  const slugOf = (tenantId: string) => `del-${tenantId.slice(-12)}`;
  const seed = async (suspendedHoursAgo = 48): Promise<string> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    await ds
      .getRepository(TenantEntity)
      .insert(new TenantEntityBuilder().withId(tenantId).withSlug(slugOf(tenantId)).build());
    await ds.getRepository(SubscriptionEntity).insert(
      new SubscriptionEntityBuilder()
        .withTenantId(tenantId)
        .withSuspension('NON_PAYMENT', new Date(Date.now() - suspendedHoursAgo * HOUR_MS))
        .build(),
    );
    return tenantId;
  };
  const request = (tenantId: string) =>
    useCase.execute({
      tenantId,
      operator: OPERATOR,
      confirmSlug: slugOf(tenantId),
      correlationId: 'corr-request',
    });
  const auditsOf = (tenantId: string) => ds.getRepository(OperatorAuditEntity).findBy({ tenantId });
  const outboxRows = (tenantId: string) => findOutboxRows(ds, { tenantIds: [tenantId] });
  const jobsOf = (tenantId: string) => ds.getRepository(TenantPurgeJobEntity).findBy({ tenantId });
  const purgeRequestedAt = async (tenantId: string): Promise<Date | null> =>
    (await ds.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId })).purgeRequestedAt;

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp({ failableOutbox: true }));
    outbox = app.get<FailingOnceOutboxPublisher>(OUTBOX_PUBLISHER);
    useCase = app.get(OperatorDeleteTenantUseCase);
    audits = app.get<IOperatorAuditRepository>(OPERATOR_AUDIT_REPOSITORY);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    subscriptions = app.get<ISubscriptionRepository>(SUBSCRIPTION_REPOSITORY);
  });

  afterAll(async () => {
    await deleteOutboxRows(ds, tenants);
    await ds.query(`DELETE FROM "billing"."operator_audit" WHERE "tenant_id" = ANY($1)`, [tenants]);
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
    await ds.getRepository(TenantEntity).delete(tenants);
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
        eventName: 'TenantPurgeRequested',
        tenantId,
        payload: expect.objectContaining({
          data: { purgeJobId, reason: 'OPERATOR_REQUEST' },
        }),
      }),
    ]);
    expect(await auditsOf(tenantId)).toEqual([
      expect.objectContaining({
        actor: OPERATOR,
        action: 'DELETE_TENANT',
        payload: { reason: 'OPERATOR_REQUEST' },
      }),
    ]);
    // Tenant isolation: nothing happened to another tenant.
    expect(await auditsOf(bystander)).toHaveLength(0);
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
    expect(await auditsOf(tenantId)).toHaveLength(0);

    await expect(request(tenantId)).resolves.toMatchObject({ status: 'REQUESTED' });
    expect(await auditsOf(tenantId)).toHaveLength(1);
    expect(await jobsOf(tenantId)).toHaveLength(1);
    expect(await outboxRows(tenantId)).toHaveLength(1);
    expect(await purgeRequestedAt(tenantId)).not.toBeNull();
  });

  it('rolls the job, purge_requested_at and the outbox row back when the audit insert fails', async () => {
    const tenantId = await seed();
    jest.spyOn(audits, 'save').mockRejectedValueOnce(new Error('audit insert failed'));

    await expect(request(tenantId)).rejects.toThrow('audit insert failed');

    expect(await jobsOf(tenantId)).toHaveLength(0);
    expect(await purgeRequestedAt(tenantId)).toBeNull();
    expect(await outboxRows(tenantId)).toHaveLength(0);
    expect(await auditsOf(tenantId)).toHaveLength(0);
  });

  it('a second delete of the same tenant is refused and leaves exactly one audit row', async () => {
    const tenantId = await seed();
    await request(tenantId);

    await expect(request(tenantId)).rejects.toBeInstanceOf(PurgeInProgressError);

    expect(await auditsOf(tenantId)).toHaveLength(1);
    expect(await jobsOf(tenantId)).toHaveLength(1);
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
    expect(await auditsOf(tenantId)).toHaveLength(1);
    expect(
      (await outboxRows(tenantId)).filter((r) => r.eventName === 'TenantPurgeRequested'),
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
    expect((await outboxRows(tenantId)).map((r) => r.eventName)).not.toContain(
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
    expect(await auditsOf(tenantId)).toHaveLength(0);
  });

  it('a wrong typed slug is refused before any lock, with nothing written', async () => {
    const tenantId = await seed();

    await expect(
      useCase.execute({ tenantId, operator: OPERATOR, confirmSlug: 'wrong', correlationId: 'c' }),
    ).rejects.toBeInstanceOf(SlugConfirmationMismatchError);

    expect(await jobsOf(tenantId)).toHaveLength(0);
    expect(await auditsOf(tenantId)).toHaveLength(0);
    expect(await purgeRequestedAt(tenantId)).toBeNull();
  });

  it('a Platform tenant with no subscription is the typed not-found and creates nothing', async () => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    await ds
      .getRepository(TenantEntity)
      .insert(new TenantEntityBuilder().withId(tenantId).withSlug(slugOf(tenantId)).build());

    await expect(request(tenantId)).rejects.toBeInstanceOf(BillingTenantNotFoundError);

    expect(await jobsOf(tenantId)).toHaveLength(0);
    expect(await auditsOf(tenantId)).toHaveLength(0);
  });
});
