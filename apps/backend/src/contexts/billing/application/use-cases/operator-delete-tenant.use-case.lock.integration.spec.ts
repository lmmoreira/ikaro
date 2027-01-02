// @tier standard

import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import { createSweepWorld, type SweepWorld } from '../../../../test/utils/billing-sweep-world';
import { PurgeInProgressError, PurgeNotAllowedError } from '../../domain/errors/purge.errors';
import { OperatorAuditEntity } from '../../infrastructure/entities/operator-audit.entity';
import { TenantPurgeJobEntity } from '../../infrastructure/entities/tenant-purge-job.entity';
import { TypeOrmOperatorAuditRepository } from '../../infrastructure/repositories/typeorm-operator-audit.repository';
import { TypeOrmTenantPurgeJobRepository } from '../../infrastructure/repositories/typeorm-tenant-purge-job.repository';
import { TenantPurgeRequesterService } from '../services/tenant-purge-requester.service';
import { DiscardTrialUseCase } from './discard-trial.use-case';
import { OperatorDeleteTenantUseCase } from './operator-delete-tenant.use-case';
import { SweepTenantPurgeUseCase } from './sweep-tenant-purge.use-case';
import { UnsuspendTenantUseCase } from './unsuspend-tenant.use-case';

const HOUR_MS = 60 * 60 * 1000;
const ROUNDS = 6;
const SLUG = 'race-tenant';
const OPERATOR = '0192f5a0-0000-7000-8000-0000000000a1';

// Lock B-R1 (docs/LOCK_CATALOG.md) between a purge request and the two real writers that can lift a
// suspension: the operator's unsuspend and a payment fact. Both end states are legal, but only
// those two: "lifted, no job" or "job, nothing lifted". "Job and lifted" means one of them read the
// subscription without `findByTenantIdForUpdate`. The interleaving is the database's, so each
// scenario repeats over fresh tenants; the end-state check holds whichever order a round takes.
describe('OperatorDeleteTenantUseCase (integration): lock B-R1 against the writers that lift a suspension and the writers that request', () => {
  let world: SweepWorld;
  let deleteTenant: OperatorDeleteTenantUseCase;
  let sweep: SweepTenantPurgeUseCase;
  let discard: DiscardTrialUseCase;
  let unsuspend: UnsuspendTenantUseCase;
  const jobs = () => world.ds.getRepository(TenantPurgeJobEntity);

  beforeAll(async () => {
    world = await createSweepWorld();
    const jobRepository = new TypeOrmTenantPurgeJobRepository(jobs(), world.clock);
    const requester = new TenantPurgeRequesterService(
      world.subscriptions,
      jobRepository,
      world.outbox,
      new TypeOrmOperatorAuditRepository(world.ds.getRepository(OperatorAuditEntity)),
      world.platform,
      world.txManager,
      world.clock,
    );
    deleteTenant = new OperatorDeleteTenantUseCase(world.platform, requester);
    sweep = new SweepTenantPurgeUseCase(
      world.subscriptions,
      world.accounts,
      world.txManager,
      world.clock,
      requester,
    );
    discard = new DiscardTrialUseCase(
      world.subscriptions,
      world.platform,
      world.txManager,
      world.clock,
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
  const audits = () => world.ds.getRepository(OperatorAuditEntity);
  // The operator's delete of a tenant the in-memory Platform double knows by this slug.
  const request = {
    execute: (input: { tenantId: string; correlationId: string }) => {
      world.platform.seed({
        tenantId: input.tenantId,
        slug: SLUG,
        countryCode: 'BR',
        timezone: 'America/Sao_Paulo',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      });
      return deleteTenant.execute({ ...input, operator: OPERATOR, confirmSlug: SLUG });
    },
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
      correlationId: uuidv7(),
    });
    await world.ds.query(
      `UPDATE "billing"."tenant_purge_jobs" SET "status" = 'COMPLETED', "completed_at" = now() WHERE "tenant_id" = $1 AND "id" = $2`,
      [tenant.tenantId, first.purgeJobId],
    );

    await expect(
      request.execute({
        tenantId: tenant.tenantId,
        correlationId: uuidv7(),
      }),
    ).rejects.toBeInstanceOf(PurgeInProgressError);
    expect(await jobs().countBy({ tenantId: tenant.tenantId })).toBe(1);
  });
  it(`an operator delete racing the daily sweep of a SELF_DISCARD tenant makes exactly one job (${ROUNDS} rounds)`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withSuspension('SELF_DISCARD', new Date(Date.now() - 30 * HOUR_MS))
            .withTrialEndsAt(null)
            .withHasEverPaid(false),
      });
      tenantIds.push(tenant.tenantId);

      const [operator, swept] = await Promise.allSettled([
        request.execute({ tenantId: tenant.tenantId, correlationId: uuidv7() }),
        sweep.execute({ tenantId: tenant.tenantId, correlationId: uuidv7() }),
      ]);

      const job = await jobs().findOneByOrFail({ tenantId: tenant.tenantId });
      expect(await jobs().countBy({ tenantId: tenant.tenantId })).toBe(1);
      const auditRows = await audits().countBy({ tenantId: tenant.tenantId });
      // One job's worth of events, whichever side won: the loser is refused before it publishes.
      const requested = world.outbox.published.filter(
        (event) => event.tenantId === tenant.tenantId && event.eventName === 'TenantPurgeRequested',
      );
      expect(requested).toHaveLength(1);
      expect(requested[0]?.data).toEqual({ purgeJobId: job.id, reason: job.reason });
      if (job.reason === 'OPERATOR_REQUEST') {
        expect(operator.status).toBe('fulfilled');
        expect(auditRows).toBe(1);
        // The sweep either read the tenant before the commit and was refused under the lock
        // (NOT_ADMITTED), or read it after and saw the purge already requested (UNCHANGED).
        expect(swept.status).toBe('fulfilled');
        expect(['NOT_ADMITTED', 'UNCHANGED']).toContain(
          (swept as PromiseFulfilledResult<{ outcome: string }>).value.outcome,
        );
      } else {
        // The sweep won: the operator is refused by the purge guard, no deadlock, no audit row.
        expect(job.reason).toBe('SELF_SERVICE_DISCARD');
        expect(swept).toMatchObject({ status: 'fulfilled', value: { outcome: 'PURGE_REQUESTED' } });
        expect(operator.status).toBe('rejected');
        expect((operator as PromiseRejectedResult).reason).toBeInstanceOf(PurgeInProgressError);
        expect(auditRows).toBe(0);
      }
    }
  });

  it('an operator delete straight after a manager discard still needs 24 hours of suspension: the discard only changes the reason', async () => {
    const tenant = await world.seedSubscription({
      configure: (b) => b.withTrialEndsAt(new Date(Date.now() + 5 * 24 * HOUR_MS)),
    });
    tenantIds.push(tenant.tenantId);
    world.platform.seed({
      tenantId: tenant.tenantId,
      slug: SLUG,
      countryCode: 'BR',
      timezone: 'America/Sao_Paulo',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    await discard.execute({
      tenantId: tenant.tenantId,
      confirmSlug: SLUG,
      correlationId: uuidv7(),
    });

    const error = await request
      .execute({ tenantId: tenant.tenantId, correlationId: uuidv7() })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PurgeNotAllowedError);
    const row = await world.subscriptionRow(tenant.tenantId);
    expect((error as PurgeNotAllowedError).availableAt?.getTime()).toBe(
      (row.suspendedAt as Date).getTime() + 24 * HOUR_MS,
    );
    expect(await jobs().countBy({ tenantId: tenant.tenantId })).toBe(0);
    expect(await audits().countBy({ tenantId: tenant.tenantId })).toBe(0);
  });
});
