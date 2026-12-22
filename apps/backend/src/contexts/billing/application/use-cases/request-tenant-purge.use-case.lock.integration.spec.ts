import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import { createSweepWorld, type SweepWorld } from '../../../../test/utils/billing-sweep-world';
import { PurgeInProgressError, PurgeNotAllowedError } from '../../domain/errors/purge.errors';
import { OperatorAuditEntity } from '../../infrastructure/entities/operator-audit.entity';
import { TenantPurgeJobEntity } from '../../infrastructure/entities/tenant-purge-job.entity';
import { TypeOrmOperatorAuditRepository } from '../../infrastructure/repositories/typeorm-operator-audit.repository';
import { TypeOrmTenantPurgeJobRepository } from '../../infrastructure/repositories/typeorm-tenant-purge-job.repository';
import { TenantPurgeRequesterService } from '../services/tenant-purge-requester.service';
import { RequestTenantPurgeUseCase } from './request-tenant-purge.use-case';
import { UnsuspendTenantUseCase } from './unsuspend-tenant.use-case';

const HOUR_MS = 60 * 60 * 1000;
const ROUNDS = 6;

// Lock B-R1 (docs/LOCK_CATALOG.md) between a purge request and the two real writers that can lift a
// suspension: the operator's unsuspend and a payment fact. Both end states are legal, but only
// those two: "lifted, no job" or "job, nothing lifted". "Job and lifted" means one of them read the
// subscription without `findByTenantIdForUpdate`. The interleaving is the database's, so each
// scenario repeats over fresh tenants; the end-state check holds whichever order a round takes.
describe('RequestTenantPurgeUseCase (integration): lock B-R1 against the writers that lift a suspension', () => {
  let world: SweepWorld;
  let request: RequestTenantPurgeUseCase;
  let unsuspend: UnsuspendTenantUseCase;
  const jobs = () => world.ds.getRepository(TenantPurgeJobEntity);

  beforeAll(async () => {
    world = await createSweepWorld();
    const jobRepository = new TypeOrmTenantPurgeJobRepository(jobs(), world.clock);
    request = new RequestTenantPurgeUseCase(
      new TenantPurgeRequesterService(
        world.subscriptions,
        jobRepository,
        world.outbox,
        world.platform,
        world.txManager,
        world.clock,
      ),
    );
    unsuspend = new UnsuspendTenantUseCase(
      world.subscriptions,
      world.accounts,
      new TypeOrmOperatorAuditRepository(world.ds.getRepository(OperatorAuditEntity)),
      world.txManager,
      world.clock,
      jobRepository,
    );
  });

  afterEach(async () => {
    await world.ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1)`, [
      tenantIds,
    ]);
    await world.ds.query(`DELETE FROM "billing"."operator_audit" WHERE "tenant_id" = ANY($1)`, [
      tenantIds,
    ]);
    tenantIds.length = 0;
    await world.cleanup();
  });

  afterAll(async () => {
    await world.destroy();
  });

  const tenantIds: string[] = [];
  const seedSuspended = async (reason: 'OPERATOR' | 'NON_PAYMENT') => {
    const tenant = await world.seedSubscription({
      configure: (b) =>
        b
          .withSuspension(reason, new Date(Date.now() - 48 * HOUR_MS))
          .withTrialEndsAt(null)
          .withHasEverPaid(true),
    });
    tenantIds.push(tenant.tenantId);
    return tenant;
  };
  const outcomeOf = async (tenantId: string) => {
    const row = await world.subscriptionRow(tenantId);
    return {
      status: row.status,
      purgeRequested: row.purgeRequestedAt !== null,
      jobs: await jobs().countBy({ tenantId }),
    };
  };

  it(`an operator unsuspend racing a purge request ends "lifted, no job" or "job, still suspended" (${ROUNDS} rounds)`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const tenant = await seedSuspended('OPERATOR');

      const [purge, lift] = await Promise.allSettled([
        request.execute({
          tenantId: tenant.tenantId,
          reason: 'OPERATOR_REQUEST',
          correlationId: uuidv7(),
        }),
        unsuspend.execute({
          tenantId: tenant.tenantId,
          operator: 'Ana Souza',
          reason: 'racing',
          correlationId: uuidv7(),
        }),
      ]);

      const end = await outcomeOf(tenant.tenantId);
      if (end.jobs === 1) {
        expect(end).toEqual({ status: 'SUSPENDED', purgeRequested: true, jobs: 1 });
        expect(purge.status).toBe('fulfilled');
        // Refused by the purge guard, not by a deadlock (40P01) or any other failure.
        expect(lift.status).toBe('rejected');
        expect((lift as PromiseRejectedResult).reason).toBeInstanceOf(PurgeInProgressError);
      } else {
        expect(end).toEqual({ status: 'ACTIVE', purgeRequested: false, jobs: 0 });
        expect(lift.status).toBe('fulfilled');
        expect(purge.status).toBe('rejected');
        expect((purge as PromiseRejectedResult).reason).toBeInstanceOf(PurgeNotAllowedError);
      }
    }
  });

  it(`a payment confirmation racing a purge request ends "paid and reactivated, no job" or "job, payment recorded, subscription untouched" (${ROUNDS} rounds)`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const tenant = await seedSuspended('NON_PAYMENT');
      const charge = await world.seedCharge(tenant, {
        status: 'OVERDUE',
        dueDate: addDaysUTC(todayUTC(), -10),
      });

      const [purge, payment] = await Promise.allSettled([
        request.execute({
          tenantId: tenant.tenantId,
          reason: 'OPERATOR_REQUEST',
          correlationId: uuidv7(),
        }),
        world.applyFact.executeWithReport({
          tenantId: tenant.tenantId,
          chargeId: charge.id,
          fact: { type: 'PAID', method: 'PIX', paidAt: new Date(), receiptUrl: null },
          recipientEmail: null,
          correlationId: uuidv7(),
        }),
      ]);

      const end = await outcomeOf(tenant.tenantId);
      const chargeStatus = (await world.chargeRows(tenant.tenantId)).find(
        (row) => row.id === charge.id,
      )!.status;
      // A payment is recorded either way: the webhook never loses money to a purge.
      expect(payment.status).toBe('fulfilled');
      expect(chargeStatus).toBe('PAID');
      if (end.jobs === 1) {
        expect(end).toEqual({ status: 'SUSPENDED', purgeRequested: true, jobs: 1 });
        expect(purge.status).toBe('fulfilled');
      } else {
        expect(end).toEqual({ status: 'ACTIVE', purgeRequested: false, jobs: 0 });
        expect((purge as PromiseRejectedResult).reason).toBeInstanceOf(PurgeNotAllowedError);
      }
    }
  });

  it('a second request after a COMPLETED job is still refused: purge_requested_at stays set', async () => {
    const tenant = await seedSuspended('OPERATOR');
    const first = await request.execute({
      tenantId: tenant.tenantId,
      reason: 'OPERATOR_REQUEST',
      correlationId: uuidv7(),
    });
    await world.ds.query(
      `UPDATE "billing"."tenant_purge_jobs" SET "status" = 'COMPLETED', "completed_at" = now() WHERE "tenant_id" = $1 AND "id" = $2`,
      [tenant.tenantId, first.purgeJobId],
    );

    await expect(
      request.execute({
        tenantId: tenant.tenantId,
        reason: 'OPERATOR_REQUEST',
        correlationId: uuidv7(),
      }),
    ).rejects.toBeInstanceOf(PurgeInProgressError);
    expect(await jobs().countBy({ tenantId: tenant.tenantId })).toBe(1);
  });
});
