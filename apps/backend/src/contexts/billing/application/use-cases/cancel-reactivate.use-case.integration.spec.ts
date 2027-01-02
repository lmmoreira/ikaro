// @tier critical

import { TypeOrmBookableUntilLockAdapter } from '../../../../shared/infrastructure/typeorm-bookable-until-lock.adapter';
import {
  addDaysUTC,
  localDateEndUTC,
  todayInTimezone,
} from '../../../../shared/utils/calendar-date';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import {
  ChargeBuilder,
  SubscriptionItemEntityBuilder,
  TenantPurgeJobEntityBuilder,
} from '../../../../test/builders/billing';
import { InMemoryBillingBookingPort } from '../../../../test/infrastructure/in-memory-billing-booking.port';
import {
  createSweepWorld,
  type SweepTenant,
  type SweepWorld,
} from '../../../../test/utils/billing-sweep-world';
import {
  databaseNow,
  holdTransaction,
  waitForBlockedLock,
} from '../../../../test/utils/booking-lock-race-world';
import { issuedPeriodWindow } from '../../domain/subscription-issue-window';
import { ANCHOR_DAY_MAX } from '../../domain/subscription.types';
import { PurgeInProgressError } from '../../domain/errors/purge.errors';
import { ReactivateNotAllowedError } from '../../domain/errors/subscription-lifecycle.errors';
import { BillingAccountEntity } from '../../infrastructure/entities/billing-account.entity';
import { OperatorAuditEntity } from '../../infrastructure/entities/operator-audit.entity';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { TenantPurgeJobEntity } from '../../infrastructure/entities/tenant-purge-job.entity';
import { SubscriptionItemEntity } from '../../infrastructure/entities/subscription-item.entity';
import { TypeOrmOperatorAuditRepository } from '../../infrastructure/repositories/typeorm-operator-audit.repository';
import { TypeOrmTenantPurgeJobRepository } from '../../infrastructure/repositories/typeorm-tenant-purge-job.repository';
import { PeriodChargeIssuer } from '../services/period-charge-issuer.service';
import { PlanChangeChargePlanner } from '../services/plan-change-charge-planner.service';
import { ProviderChargeReissueService } from '../services/provider-charge-reissue.service';
import { RecoveryChargePlanner } from '../services/recovery-charge-planner.service';
import { CancelSubscriptionUseCase } from './cancel-subscription.use-case';
import { GetBillingSummaryUseCase } from './get-billing-summary.use-case';
import { ReactivateSubscriptionUseCase } from './reactivate-subscription.use-case';
import { SavePlanUseCase } from './save-plan.use-case';
import { SetTenantExemptUseCase } from './set-tenant-exempt.use-case';
import { UnsuspendTenantUseCase } from './unsuspend-tenant.use-case';

const ZONE = 'America/Sao_Paulo';
const HOTSITE = { featureKey: 'HOTSITE' as const, tier: 'STANDARD' as const };

// The real repositories, row locks and transactions against Postgres (docs/LOCK_CATALOG.md B-R1,
// B-C1 and the open-recovery unique). The clock is the real one; the fake provider sits behind the
// real registry; the seeded BR price list prices every feature.
describe('CancelSubscriptionUseCase and ReactivateSubscriptionUseCase (integration, UC-133, UC-134)', () => {
  let world: SweepWorld;
  let issuer: PeriodChargeIssuer;
  let cancel: CancelSubscriptionUseCase;
  let reactivate: ReactivateSubscriptionUseCase;
  let savePlan: SavePlanUseCase;
  let setExempt: SetTenantExemptUseCase;
  let booking: InMemoryBillingBookingPort;
  let purgeJobs: TypeOrmTenantPurgeJobRepository;
  let unsuspend: UnsuspendTenantUseCase;
  const today = () => todayInTimezone(ZONE, new Date());

  beforeAll(async () => {
    world = await createSweepWorld();
    booking = new InMemoryBillingBookingPort();
    purgeJobs = new TypeOrmTenantPurgeJobRepository(
      world.ds.getRepository(TenantPurgeJobEntity),
      world.clock,
    );
    unsuspend = new UnsuspendTenantUseCase(
      world.subscriptions,
      world.accounts,
      new TypeOrmOperatorAuditRepository(world.ds.getRepository(OperatorAuditEntity)),
      world.txManager,
      world.clock,
      purgeJobs,
    );
    issuer = new PeriodChargeIssuer(
      world.subscriptions,
      world.accounts,
      world.charges,
      world.prices,
      world.txManager,
      world.clock,
      world.creation,
    );
    const recoveryPlanner = new RecoveryChargePlanner(world.charges, world.prices);
    const reissue = new ProviderChargeReissueService(world.cancellation, world.creation);
    cancel = new CancelSubscriptionUseCase(
      world.subscriptions,
      world.accounts,
      world.charges,
      world.txManager,
      world.clock,
      world.cancellation,
    );
    reactivate = new ReactivateSubscriptionUseCase(
      world.subscriptions,
      world.accounts,
      world.charges,
      world.txManager,
      world.clock,
      purgeJobs,
      recoveryPlanner,
      reissue,
      issuer,
    );
    savePlan = new SavePlanUseCase(
      world.subscriptions,
      world.accounts,
      world.charges,
      world.prices,
      booking,
      new TypeOrmBookableUntilLockAdapter(),
      world.txManager,
      world.clock,
      new PlanChangeChargePlanner(world.charges, world.prices, recoveryPlanner),
      reissue,
      issuer,
    );
    setExempt = new SetTenantExemptUseCase(
      world.subscriptions,
      new TypeOrmOperatorAuditRepository(world.ds.getRepository(OperatorAuditEntity)),
      world.txManager,
      world.clock,
      world.platform,
      { appEnv: 'local', platformOwnerSlug: null },
      world.charges,
      world.cancellation,
      purgeJobs,
    );
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    booking.clear();
    world.outbox.published.length = 0;
    await world.cleanup();
  });

  afterAll(async () => {
    await world.destroy();
  });

  const input = (tenant: SweepTenant) => ({
    tenantId: tenant.tenantId,
    correlationId: 'corr-s20',
  });
  // Both answers read through one loose shape, so a test can name the field it checks.
  interface Answer {
    status?: string;
    cancelAt?: string | null;
    openCharge?: { id: string } | null;
  }
  const doCancel = (tenant: SweepTenant): Promise<Answer> => cancel.execute(input(tenant));
  const doReactivate = (tenant: SweepTenant): Promise<Answer> => reactivate.execute(input(tenant));

  // An ACTIVE tenant whose paid period ends the day before `effective`, with the next period's
  // invoice already issued: the cancel's usual customer.
  async function seedActive(
    daysUntilEffective = 9,
    billable = true,
  ): Promise<{ tenant: SweepTenant; effective: string }> {
    const effective = addDaysUTC(today(), daysUntilEffective);
    const anchorDay = Math.min(Number(effective.slice(8, 10)), ANCHOR_DAY_MAX);
    const nextDue = issuedPeriodWindow(CalendarDate.reconstitute(effective), anchorDay).nextDueDate;
    const tenant = await world.seedSubscription({
      configure: (b) => b.withStatus('ACTIVE').withTrialEndsAt(null).withNextDueDate(nextDue.value),
      billable,
    });
    await world.ds.getRepository(SubscriptionEntity).update(
      { tenantId: tenant.tenantId },
      {
        anchorDay,
        currentPeriodStart: world.daysAgo(20),
        currentPeriodEnd: localDateEndUTC(addDaysUTC(effective, -1), ZONE),
      },
    );
    return { tenant, effective };
  }

  const openRecovery = async (tenant: SweepTenant) =>
    (await world.chargeRows(tenant.tenantId)).filter(
      (row) => row.kind === 'RECOVERY' && (row.status === 'PENDING' || row.status === 'OVERDUE'),
    );

  // M27-S03, UC-134 A1: a purge requested refuses under B-R1, with the job state read from Postgres.
  describe('a tenant with a purge requested', () => {
    const jobTenants: string[] = [];

    afterEach(async () => {
      if (jobTenants.length > 0) {
        await world.ds.query(
          `DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1::uuid[])`,
          [jobTenants],
        );
        jobTenants.length = 0;
      }
    });

    async function seedPurging(status: string, suspension: 'NON_PAYMENT' | 'OPERATOR') {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('SUSPENDED')
            .withSuspension(suspension, world.daysAgo(3))
            .withTrialEndsAt(null)
            .withPurgeRequestedAt(new Date()),
      });
      jobTenants.push(tenant.tenantId);
      await world.ds.getRepository(TenantPurgeJobEntity).insert(
        new TenantPurgeJobEntityBuilder()
          .withTenantId(tenant.tenantId)
          .withStatus(status)
          .withCompletedAt(status === 'COMPLETED' ? new Date() : null)
          .build(),
      );
      return tenant;
    }

    it.each(['REQUESTED', 'IN_PROGRESS', 'FAILED'])(
      'reactivate is refused with PURGE_IN_PROGRESS while the job is %s, and writes no charge',
      async (status) => {
        const tenant = await seedPurging(status, 'NON_PAYMENT');

        await expect(doReactivate(tenant)).rejects.toBeInstanceOf(PurgeInProgressError);

        expect(await world.chargeRows(tenant.tenantId)).toHaveLength(0);
        expect((await world.subscriptionRow(tenant.tenantId)).status).toBe('SUSPENDED');
      },
    );

    it('reactivate is refused with REACTIVATE_NOT_ALLOWED (PURGED) once the job is COMPLETED', async () => {
      const tenant = await seedPurging('COMPLETED', 'NON_PAYMENT');

      await expect(doReactivate(tenant)).rejects.toMatchObject({ reason: 'PURGED' });
    });

    it('unsuspend is refused the same way and leaves the suspension in place', async () => {
      const tenant = await seedPurging('IN_PROGRESS', 'OPERATOR');
      const completed = await seedPurging('COMPLETED', 'OPERATOR');
      const lift = (t: SweepTenant) =>
        unsuspend.execute({
          tenantId: t.tenantId,
          operator: 'Ana',
          reason: 'mistake',
          correlationId: 'corr-s03',
        });

      await expect(lift(tenant)).rejects.toBeInstanceOf(PurgeInProgressError);
      await expect(lift(completed)).rejects.toMatchObject({ reason: 'PURGED' });

      expect((await world.subscriptionRow(tenant.tenantId)).status).toBe('SUSPENDED');
      expect(world.outbox.published).toHaveLength(0);
    });

    it('set and clear exempt are refused the same way, and write no audit row', async () => {
      const tenant = await seedPurging('IN_PROGRESS', 'OPERATOR');
      const completed = await seedPurging('COMPLETED', 'OPERATOR');
      const run = (t: SweepTenant, exempt: boolean) =>
        setExempt.execute({
          tenantId: t.tenantId,
          operator: 'Ana',
          reason: 'partner account',
          exempt,
          correlationId: 'corr-s12-exempt',
        });

      await expect(run(tenant, true)).rejects.toBeInstanceOf(PurgeInProgressError);
      await expect(run(tenant, false)).rejects.toBeInstanceOf(PurgeInProgressError);
      await expect(run(completed, true)).rejects.toMatchObject({ reason: 'PURGED' });

      expect((await world.subscriptionRow(tenant.tenantId)).status).toBe('SUSPENDED');
      expect(
        await world.ds.query(
          `SELECT 1 FROM "billing"."operator_audit" WHERE "tenant_id" = ANY($1::uuid[])`,
          [[tenant.tenantId, completed.tenantId]],
        ),
      ).toHaveLength(0);
      expect(world.outbox.published).toHaveLength(0);
    });

    it("does not refuse another tenant's reactivation (tenant isolation)", async () => {
      await seedPurging('IN_PROGRESS', 'NON_PAYMENT');
      const other = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('SUSPENDED')
            .withSuspension('NON_PAYMENT', world.daysAgo(3))
            .withTrialEndsAt(null),
      });

      await expect(doReactivate(other)).resolves.toBeDefined();
    });
  });

  describe('reactivate', () => {
    it('B-R1 and the open-recovery unique: two simultaneous reactivates leave one open recovery charge and both answers carry it', async () => {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('SUSPENDED')
            .withSuspension('NON_PAYMENT', world.daysAgo(3))
            .withTrialEndsAt(null),
      });

      const [first, second] = await Promise.all([doReactivate(tenant), doReactivate(tenant)]);

      const rows = await openRecovery(tenant);
      expect(rows).toHaveLength(1);
      expect((first.openCharge as { id: string }).id).toBe(rows[0]!.id);
      expect((second.openCharge as { id: string }).id).toBe(rows[0]!.id);
      expect(rows[0]!.providerCreationStatus).toBe('READY');
    });

    it('B-R1: a manager reactivate racing a plan save on a payment-suspended subscription leaves exactly one open recovery charge, priced from the plan that won', async () => {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('SUSPENDED')
            .withSuspension('CANCELED', world.daysAgo(3))
            .withTrialEndsAt(null),
      });
      await world.ds
        .getRepository(SubscriptionItemEntity)
        .insert(
          new SubscriptionItemEntityBuilder()
            .withTenantId(tenant.tenantId)
            .withSubscriptionId(tenant.subscriptionId)
            .withFeatureKey('BOOKING')
            .withStartsAt(world.daysAgo(30))
            .build(),
        );

      const settled = await Promise.allSettled([
        doReactivate(tenant),
        savePlan.execute({
          tenantId: tenant.tenantId,
          items: [HOTSITE],
          actorId: 'manager-1',
          correlationId: 'corr-save',
        }),
      ]);

      expect(settled).toEqual([
        expect.objectContaining({ status: 'fulfilled' }),
        expect.objectContaining({ status: 'fulfilled' }),
      ]);
      const rows = await openRecovery(tenant);
      expect(rows).toHaveLength(1);
      // Whichever came first, the surviving charge carries the saved selection: HOTSITE alone.
      const selection = (await world.subscriptions.findByTenantId(tenant.tenantId))!.selection;
      const lines = (await world.charges.findById(tenant.tenantId, rows[0]!.id))!.lines.map(
        (line) => line.featureKey,
      );
      expect(lines.sort()).toEqual(selection.map((entry) => entry.featureKey).sort());
      expect(lines).toEqual(['HOTSITE']);
    });

    it('a sweep-held recovery charge is created at the provider by the reactivate once the address is saved, and no second one is made', async () => {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('SUSPENDED')
            .withSuspension('NON_PAYMENT', world.daysAgo(3))
            .withTrialEndsAt(null),
      });
      const held = await world.seedCharge(tenant, {
        kind: 'RECOVERY',
        dueDate: addDaysUTC(today(), 5),
        ready: false,
      });

      const result = await doReactivate(tenant);

      expect((result.openCharge as { id: string }).id).toBe(held.id);
      const rows = await openRecovery(tenant);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: held.id, providerCreationStatus: 'READY' });
    });

    it('a provider that cannot create the charge → BILLING_PROVIDER_UNAVAILABLE, the charge stays PENDING for S05’s retry, which makes it payable', async () => {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('SUSPENDED')
            .withSuspension('NON_PAYMENT', world.daysAgo(3))
            .withTrialEndsAt(null),
      });
      world.provider.failNextCall('UNAVAILABLE');

      await expect(doReactivate(tenant)).rejects.toMatchObject({
        code: 'BILLING_PROVIDER_UNAVAILABLE',
      });

      const [pending] = await openRecovery(tenant);
      expect(pending).toMatchObject({ status: 'PENDING', providerCreationStatus: 'PENDING' });
      // Inside the failed attempt's creation lease nobody else may create it (the retry waits)...
      await expect(
        world.creation.execute({
          tenantId: tenant.tenantId,
          chargeId: pending!.id,
          correlationId: 'corr-retry-inside-lease',
        }),
      ).resolves.toBe('NOT_CLAIMED');
      // ...and once the lease is over the retry makes that same charge payable.
      await world.ds.query(
        `UPDATE "billing"."charges" SET "provider_creation_last_attempt_at" = now() - interval '1 hour' WHERE "id" = $1`,
        [pending!.id],
      );
      await expect(
        world.creation.execute({
          tenantId: tenant.tenantId,
          chargeId: pending!.id,
          correlationId: 'corr-retry',
        }),
      ).resolves.toBe('READY');
      expect(await openRecovery(tenant)).toEqual([
        expect.objectContaining({ id: pending!.id, providerCreationStatus: 'READY' }),
      ]);
    });

    it('the old charge the provider says was just paid is the payment: reactivated through ApplyChargeFactService, no recovery charge', async () => {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('SUSPENDED')
            .withSuspension('NON_PAYMENT', world.daysAgo(3))
            .withTrialEndsAt(null),
      });
      const stale = await world.seedCharge(tenant, {
        period: [addDaysUTC(today(), -30), addDaysUTC(today(), -1)],
        dueDate: addDaysUTC(today(), -30),
        status: 'OVERDUE',
      });
      world.provider.simulatePayment(stale.providerChargeId!, 'PIX');

      const result = await doReactivate(tenant);

      expect(result.openCharge).toBeNull();
      expect(await openRecovery(tenant)).toHaveLength(0);
      const row = await world.subscriptionRow(tenant.tenantId);
      expect(row.status).toBe('ACTIVE');
    });

    // A trial's selection is stored as items that start at the trial's end. A trial that never paid and was
    // canceled has none of them in force, so a recovery payment used to leave it ACTIVE with no feature.
    it('a trial that never paid and was canceled: paying its recovery charge ends ACTIVE with its selection in force from the payment', async () => {
      const trialEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('TRIALING')
            .withTrialEndsAt(trialEnd)
            .withNextDueDate(addDaysUTC(today(), 10)),
      });
      await world.ds
        .getRepository(SubscriptionItemEntity)
        .update({ tenantId: tenant.tenantId }, { startsAt: trialEnd });

      await doCancel(tenant);
      await doReactivate(tenant);
      const [recovery] = await openRecovery(tenant);
      expect(recovery).toBeDefined();
      const paidAt = new Date();
      await world.applyFact.execute({
        tenantId: tenant.tenantId,
        chargeId: recovery!.id,
        fact: { type: 'PAID', method: 'PIX', paidAt, receiptUrl: null },
        recipientEmail: null,
        correlationId: 'corr-trial-recovery',
      });

      expect((await world.subscriptionRow(tenant.tenantId)).status).toBe('ACTIVE');
      const items = await world.ds
        .getRepository(SubscriptionItemEntity)
        .find({ where: { tenantId: tenant.tenantId } });
      expect(items.length).toBeGreaterThan(0);
      const now = Date.now();
      // Entitled now: every item is in force, none still waits for the trial's old end.
      expect(
        items.every(
          (item) =>
            item.startsAt.getTime() <= now && (item.endsAt === null || item.endsAt.getTime() > now),
        ),
      ).toBe(true);
    });

    it('undoing a scheduled cancel inside the paid period invoices the cancelled period exactly once, with its own dates and no due-date advance beyond it', async () => {
      const { tenant, effective } = await seedActive();
      const original = await world.subscriptionRow(tenant.tenantId);
      const next = await world.seedCharge(tenant, {
        period: [effective, addDaysUTC(effective, 29)],
        dueDate: effective,
      });

      await doCancel(tenant);
      const afterCancel = await world.subscriptionRow(tenant.tenantId);
      expect(afterCancel.cancelAt).not.toBeNull();
      expect((await world.chargeRows(tenant.tenantId)).find((r) => r.id === next.id)).toMatchObject(
        {
          status: 'CANCELED',
          providerCancelPending: false,
        },
      );

      const result = await doReactivate(tenant);

      expect(result.openCharge).toBeNull();
      const after = await world.subscriptionRow(tenant.tenantId);
      expect(after.cancelAt).toBeNull();
      expect(after.nextDueDate).toBe(original.nextDueDate);
      const live = (await world.chargeRows(tenant.tenantId)).filter(
        (r) => r.kind === 'PERIOD' && r.status !== 'CANCELED' && r.periodStart === effective,
      );
      expect(live).toHaveLength(1);
      expect(live[0]).toMatchObject({
        id: expect.not.stringMatching(next.id),
        providerCreationStatus: 'READY',
      });
    });

    it('two simultaneous undo calls: one undoes the cancel, the other finds nothing to reactivate, and the period is invoiced once', async () => {
      const { tenant, effective } = await seedActive();
      await world.seedCharge(tenant, {
        period: [effective, addDaysUTC(effective, 29)],
        dueDate: effective,
      });
      await doCancel(tenant);

      const settled = await Promise.allSettled([doReactivate(tenant), doReactivate(tenant)]);

      expect(settled.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      const failure = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(failure.reason).toBeInstanceOf(ReactivateNotAllowedError);
      const live = (await world.chargeRows(tenant.tenantId)).filter(
        (r) => r.kind === 'PERIOD' && r.status !== 'CANCELED' && r.periodStart === effective,
      );
      expect(live).toHaveLength(1);
    });
  });

  describe('the acceptance criteria that need real rows', () => {
    it('undoing a cancel outside the issue lead issues nothing yet: the due date is back at the cancelled period and the job picks it up later', async () => {
      const { tenant, effective } = await seedActive(20);

      await doCancel(tenant);
      await doReactivate(tenant);

      const row = await world.subscriptionRow(tenant.tenantId);
      expect([row.cancelAt, row.nextDueDate]).toEqual([null, effective]);
      expect(await world.chargeRows(tenant.tenantId)).toHaveLength(0);
    });

    it('a live charge already holding the cancelled period keeps the due date where it is, so the issue job never collides on the period index', async () => {
      const { tenant, effective } = await seedActive();
      const before = await world.subscriptionRow(tenant.tenantId);
      await world.ds
        .getRepository(SubscriptionEntity)
        .update({ tenantId: tenant.tenantId }, { cancelAt: before.currentPeriodEnd });
      const live = await world.seedCharge(tenant, {
        period: [effective, addDaysUTC(effective, 29)],
        dueDate: effective,
      });

      await doReactivate(tenant);

      const row = await world.subscriptionRow(tenant.tenantId);
      expect([row.cancelAt, row.nextDueDate]).toEqual([null, before.nextDueDate]);
      const rows = await world.chargeRows(tenant.tenantId);
      expect(rows.map((r) => r.id)).toEqual([live.id]);
    });

    it('a recovery charge needs the billing address: without it nothing is created and the stale charge stays payable (422)', async () => {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('SUSPENDED')
            .withSuspension('NON_PAYMENT', world.daysAgo(3))
            .withTrialEndsAt(null),
        billable: false,
      });
      const stale = await world.seedCharge(tenant, {
        period: [addDaysUTC(today(), -30), addDaysUTC(today(), -1)],
        dueDate: addDaysUTC(today(), -30),
        status: 'OVERDUE',
      });

      await expect(doReactivate(tenant)).rejects.toMatchObject({
        code: 'BILLING_ADDRESS_REQUIRED',
      });

      const rows = await world.chargeRows(tenant.tenantId);
      expect(rows.map((r) => [r.id, r.status])).toEqual([[stale.id, 'OVERDUE']]);
    });

    it('undoing a cancel with no billing address holds the period (nothing lost): once the address is saved the issue step invoices it exactly once', async () => {
      const { tenant, effective } = await seedActive(9, false);

      await doCancel(tenant);
      const result = await doReactivate(tenant);

      // Undone and held: no charge, no error, and the due date is back at the cancelled period.
      expect(result).toEqual({ cancelAt: null, openCharge: null });
      const held = await world.subscriptionRow(tenant.tenantId);
      expect([held.cancelAt, held.nextDueDate]).toEqual([null, effective]);
      expect(await world.chargeRows(tenant.tenantId)).toHaveLength(0);

      // The manager saves the billing identity; the issue step (the job's, run for this tenant) finishes it.
      await world.ds.getRepository(BillingAccountEntity).update(
        { tenantId: tenant.tenantId },
        {
          taxIdType: 'CPF',
          taxId: '11144477735',
          address: {
            street: 'Rua A',
            number: '10',
            city: 'São Paulo',
            state: 'SP',
            zipCode: '01310-100',
          },
        },
      );
      await expect(
        issuer.execute({ tenantId: tenant.tenantId, correlationId: 'corr-issue' }),
      ).resolves.toMatchObject({ outcome: 'ISSUED' });
      // A second run finds the period already issued and adds nothing.
      await issuer.execute({ tenantId: tenant.tenantId, correlationId: 'corr-issue-again' });

      const rows = (await world.chargeRows(tenant.tenantId)).filter(
        (row) => row.kind === 'PERIOD' && row.status !== 'CANCELED',
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ periodStart: effective, providerCreationStatus: 'READY' });
    });

    it('after a paid recovery month, a cancel keeps the month the manager paid for (the older paid invoices end long before it)', async () => {
      const { tenant } = await seedActive();
      const recoveryEnd = addDaysUTC(today(), 25);
      await world.ds
        .getRepository(SubscriptionEntity)
        .update(
          { tenantId: tenant.tenantId },
          { currentPeriodEnd: localDateEndUTC(recoveryEnd, ZONE) },
        );
      const old = new ChargeBuilder()
        .withTenantId(tenant.tenantId)
        .withSubscriptionId(tenant.subscriptionId)
        .withPeriod(addDaysUTC(today(), -120), addDaysUTC(today(), -90))
        .withDueDate(addDaysUTC(today(), -120))
        .withVersion(undefined)
        .withPaid('PIX', world.daysAgo(121))
        .build();
      await world.charges.save(old);

      const result = await doCancel(tenant);

      expect(result).toEqual({ cancelAt: localDateEndUTC(recoveryEnd, ZONE).toISOString() });
    });

    it('a plan save that wins after the reactivate re-issues the recovery charge at the new amount, whatever the suspension reason', async () => {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b
            .withStatus('SUSPENDED')
            .withSuspension('CANCELED', world.daysAgo(3))
            .withTrialEndsAt(null),
      });
      await world.ds
        .getRepository(SubscriptionItemEntity)
        .insert(
          new SubscriptionItemEntityBuilder()
            .withTenantId(tenant.tenantId)
            .withSubscriptionId(tenant.subscriptionId)
            .withFeatureKey('BOOKING')
            .withStartsAt(world.daysAgo(30))
            .build(),
        );
      const first = await doReactivate(tenant);

      await savePlan.execute({
        tenantId: tenant.tenantId,
        items: [HOTSITE],
        actorId: 'manager-1',
        correlationId: 'corr-save-after',
      });

      const rows = await openRecovery(tenant);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).not.toBe(first.openCharge!.id);
      const lines = (await world.charges.findById(tenant.tenantId, rows[0]!.id))!.lines;
      expect(lines.map((line) => line.featureKey)).toEqual(['HOTSITE']);
    });
  });

  describe('cancel', () => {
    // M26-S40: the cancel page shows `cancelEffectiveAt` before the click, from the same
    // `readCancelAt`; on real rows it must be exactly what the cancel then schedules.
    describe('the billing summary previews the date the cancel schedules', () => {
      const previewOf = async (tenant: SweepTenant): Promise<string | null> => {
        const summary = await new GetBillingSummaryUseCase(
          world.subscriptions,
          world.accounts,
          world.charges,
          world.prices,
          world.clock,
        ).execute({ tenantId: tenant.tenantId });
        if (summary.provisioning)
          throw new Error('the tenant was seeded, so it is not provisioning');
        return summary.cancelEffectiveAt;
      };

      it('an active tenant: the end of its paid period', async () => {
        const { tenant, effective } = await seedActive();

        const preview = await previewOf(tenant);
        const result = await doCancel(tenant);

        expect(preview).toBe(localDateEndUTC(addDaysUTC(effective, -1), ZONE).toISOString());
        expect(result).toEqual({ cancelAt: preview });
      });

      it('after a paid recovery month: the month the manager paid for, not an older paid invoice', async () => {
        const { tenant } = await seedActive();
        const recoveryEnd = addDaysUTC(today(), 25);
        await world.ds
          .getRepository(SubscriptionEntity)
          .update(
            { tenantId: tenant.tenantId },
            { currentPeriodEnd: localDateEndUTC(recoveryEnd, ZONE) },
          );
        await world.charges.save(
          new ChargeBuilder()
            .withTenantId(tenant.tenantId)
            .withSubscriptionId(tenant.subscriptionId)
            .withPeriod(addDaysUTC(today(), -120), addDaysUTC(today(), -90))
            .withDueDate(addDaysUTC(today(), -120))
            .withVersion(undefined)
            .withPaid('PIX', world.daysAgo(121))
            .build(),
        );

        const preview = await previewOf(tenant);
        const result = await doCancel(tenant);

        expect(preview).toBe(localDateEndUTC(recoveryEnd, ZONE).toISOString());
        expect(result).toEqual({ cancelAt: preview });
      });
    });

    it('B-R1: a payment that lands first leaves the subscription ACTIVE with a cancel scheduled at the paid end, not an immediate suspension', async () => {
      const tenant = await world.seedSubscription({
        configure: (b) =>
          b.withStatus('PAST_DUE').withPastDueSince(world.daysAgo(3)).withTrialEndsAt(null),
      });
      const periodEnd = addDaysUTC(today(), 29);
      // The holder's shape is a payment: the subscription row, moved back to ACTIVE, committed.
      const holder = await holdTransaction({ txManager: world.txManager }, async () => {
        const subscription = await world.subscriptions.findByTenantIdForUpdate(tenant.tenantId);
        subscription!.markPeriodPaid(
          CalendarDate.reconstitute(today()),
          CalendarDate.reconstitute(periodEnd),
          new Date(),
          'corr-holder',
          null,
        );
        await world.subscriptions.save(subscription!);
      });
      // Everything after the holder is in the `try`: whatever fails, the holder is released and the
      // cancel, once started, is awaited before the fixtures are cleaned up.
      let cancelling: Promise<unknown> = Promise.resolve();
      let result: unknown;
      try {
        const since = await databaseNow(world.ds);
        cancelling = doCancel(tenant).then(
          (value) => value,
          (err: unknown) => err,
        );
        await waitForBlockedLock(world.ds, 'row', since);
      } finally {
        await holder.release();
        result = await cancelling;
      }

      expect(result).toEqual({ cancelAt: localDateEndUTC(periodEnd, ZONE).toISOString() });
      const row = await world.subscriptionRow(tenant.tenantId);
      expect(row.status).toBe('ACTIVE');
    });

    it('a cancel racing an in-flight provider creation: the orphan provider charge is marked provider_cancel_pending and cancelled by the retry', async () => {
      const { tenant, effective } = await seedActive();
      const pending = await world.seedCharge(tenant, {
        period: [effective, addDaysUTC(effective, 29)],
        dueDate: effective,
        ready: false,
      });
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let providerHasIt!: () => void;
      const providerHasTheInvoice = new Promise<void>((resolve) => {
        providerHasIt = resolve;
      });
      const createCharge = world.provider.createCharge.bind(world.provider);
      jest.spyOn(world.provider, 'createCharge').mockImplementationOnce(async (input) => {
        const created = await createCharge(input);
        providerHasIt();
        await gate;
        return created;
      });

      const creating = world.creation.execute({
        tenantId: tenant.tenantId,
        chargeId: pending.id,
        correlationId: 'corr-create',
      });
      try {
        // The provider has the invoice, and its answer is held back, while the manager cancels.
        await providerHasTheInvoice;
        await doCancel(tenant);
        // The provider cancel that creation then makes fails once: the orphan stays flagged.
        world.provider.failNextCall('UNAVAILABLE');
      } finally {
        release();
        await creating;
      }

      const row = (await world.chargeRows(tenant.tenantId)).find((r) => r.id === pending.id)!;
      expect(row).toMatchObject({ status: 'CANCELED', providerCancelPending: true });
      expect(row.providerChargeId).not.toBeNull();
      // S07's retry (the same service the cancel runs after commit) cancels it at the provider.
      await world.cancellation.execute({
        tenantId: tenant.tenantId,
        chargeIds: [pending.id],
        correlationId: 'corr-retry',
      });
      const settled = (await world.chargeRows(tenant.tenantId)).find((r) => r.id === pending.id)!;
      expect(settled.providerCancelPending).toBe(false);
    });

    it('a provider cancel that fails leaves the local cancel saved and flagged for reconcile (A2)', async () => {
      const { tenant, effective } = await seedActive();
      const next = await world.seedCharge(tenant, {
        period: [effective, addDaysUTC(effective, 29)],
        dueDate: effective,
      });
      world.provider.failNextCall('UNAVAILABLE');

      const result = await doCancel(tenant);

      expect(result.cancelAt).toBeDefined();
      expect((await world.chargeRows(tenant.tenantId)).find((r) => r.id === next.id)).toMatchObject(
        {
          status: 'CANCELED',
          providerCancelPending: true,
        },
      );
    });

    it('negative guarantee: a late payment on the invoice the cancel closed keeps access to the paid period (the cancel date moves to its end)', async () => {
      const { tenant, effective } = await seedActive();
      const next = await world.seedCharge(tenant, {
        period: [effective, addDaysUTC(effective, 29)],
        dueDate: effective,
      });
      world.provider.failNextCall('UNAVAILABLE');
      await doCancel(tenant);
      world.provider.simulatePayment(next.providerChargeId!, 'PIX');

      await world.cancellation.execute({
        tenantId: tenant.tenantId,
        chargeIds: [next.id],
        correlationId: 'corr-late',
      });

      const rows = await world.chargeRows(tenant.tenantId);
      expect(rows.find((r) => r.id === next.id)!.status).toBe('PAID');
      const row = await world.subscriptionRow(tenant.tenantId);
      expect(row.status).toBe('ACTIVE');
      expect(row.cancelAt).toEqual(localDateEndUTC(addDaysUTC(effective, 29), ZONE));
    });

    it("tenant isolation: cancelling tenant A's subscription leaves tenant B's subscription and invoice untouched", async () => {
      const a = await seedActive();
      const b = await seedActive();
      const theirs = await world.seedCharge(b.tenant, {
        period: [b.effective, addDaysUTC(b.effective, 29)],
        dueDate: b.effective,
      });

      await doCancel(a.tenant);

      expect((await world.subscriptionRow(b.tenant.tenantId)).cancelAt).toBeNull();
      expect(
        (await world.chargeRows(b.tenant.tenantId)).find((r) => r.id === theirs.id)!.status,
      ).toBe('PENDING');
    });
  });

  describe('the operator’s exempt hook (UC-137 step 1)', () => {
    it('setting exempt cancels the open charge locally and at the provider, in the same call', async () => {
      const { tenant, effective } = await seedActive();
      const open = await world.seedCharge(tenant, {
        period: [effective, addDaysUTC(effective, 29)],
        dueDate: effective,
      });

      await setExempt.execute({
        tenantId: tenant.tenantId,
        operator: 'Ana Souza',
        reason: 'partner account',
        exempt: true,
        correlationId: 'corr-exempt',
      });

      const row = (await world.chargeRows(tenant.tenantId)).find((r) => r.id === open.id)!;
      expect(row).toMatchObject({ status: 'CANCELED', providerCancelPending: false });
      expect((await world.subscriptionRow(tenant.tenantId)).exempt).toBe(true);
    });

    it('a payment found at the provider while the operator exempts the tenant is recorded, and its ChargePaid is flagged exempt so no receipt goes out', async () => {
      const { tenant, effective } = await seedActive();
      const open = await world.seedCharge(tenant, {
        period: [effective, addDaysUTC(effective, 29)],
        dueDate: effective,
      });
      world.provider.simulatePayment(open.providerChargeId!, 'PIX');
      world.outbox.published.length = 0;

      await setExempt.execute({
        tenantId: tenant.tenantId,
        operator: 'Ana Souza',
        reason: 'partner account',
        exempt: true,
        correlationId: 'corr-exempt-paid',
      });

      const row = (await world.chargeRows(tenant.tenantId)).find((r) => r.id === open.id)!;
      expect(row.status).toBe('PAID');
      expect((await world.subscriptionRow(tenant.tenantId)).exempt).toBe(true);
      const paid = world.outbox.published.filter((event) => event.eventName === 'ChargePaid');
      expect(paid).toHaveLength(1);
      expect(paid[0]?.data).toMatchObject({ exempt: true, recipientEmail: null });
    });
  });
});
