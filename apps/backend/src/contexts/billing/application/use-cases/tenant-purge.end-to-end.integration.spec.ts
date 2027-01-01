// @tier critical

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { OutboxRelayService } from '../../../../shared/infrastructure/outbox/outbox-relay.service';
import { SLEEPER } from '../../../../shared/ports/sleeper.port';
import {
  TENANT_ACCESS_PORT,
  type TenantAccessPort,
} from '../../../../shared/ports/tenant-access.port';
import { TenantBuilder } from '../../../../test/builders/platform';
import { TenantPurgeRequestedEventBuilder } from '../../../../test/builders/shared';
import type { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { findOutboxRows } from '../../../../test/utils/outbox-rows';
import {
  deleteTenantRowsEverywhere,
  KEPT_TABLES,
  NOT_SEEDED,
  countTenantRows,
  seedPurgeWorld,
  tablesWithTenantId,
  type PurgeWorld,
} from '../../../../test/utils/purge-world';
import { bindChargeToFakeProvider } from '../../../../test/utils/seed-billing-tenant';
import { FakeBillingProvider } from '../../infrastructure/providers/fake-billing.provider';
import { BOOKING_TENANT_ERASER } from '../../../booking/application/ports/booking-tenant-eraser.port';
import { TypeOrmBookingTenantEraserRepository } from '../../../booking/infrastructure/repositories/typeorm-booking-tenant-eraser.repository';
import { TENANT_REPOSITORY } from '../../../platform/application/ports/tenant-repository.port';
import type { ITenantRepository } from '../../../platform/application/ports/tenant-repository.port';
import { FRONTEND_REVALIDATION_PORT } from '../../../platform/application/ports/frontend-revalidation.port';
import { PlatformModule } from '../../../platform/platform.module';
import { InMemoryFrontendRevalidationPort } from '../../../../test/infrastructure/in-memory-frontend-revalidation.port';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';
import type { ChargeFact } from '../helpers/charge-fact';
import { ApplyChargeFactService } from '../services/apply-charge-fact.service';
import { ListOperatorAccountsUseCase } from './list-operator-accounts.use-case';
import { SweepTenantPurgeUseCase } from './sweep-tenant-purge.use-case';
import { OperatorDeleteTenantUseCase } from './operator-delete-tenant.use-case';
import { RetryTenantPurgeUseCase } from './retry-tenant-purge.use-case';
import type { IBookingTenantEraser } from '../../../booking/application/ports/booking-tenant-eraser.port';

const OPERATOR = '0192f5a0-0000-7000-8000-0000000000a1';

const PAID: ChargeFact = {
  type: 'PAID',
  method: 'PIX',
  paidAt: new Date(),
  receiptUrl: 'https://receipt.example.test/late',
};

// A BOOKING eraser that delegates to the real one and, when told, fails the way the database does:
// class 23 (an integrity error: permanent) or 55P03 (lock not available: transient).
class FlakyBookingEraser implements IBookingTenantEraser {
  real!: IBookingTenantEraser;
  failWith: { code: string; times: number; after?: number } | null = null;
  private passed = 0;

  reset(): void {
    this.failWith = null;
    this.passed = 0;
  }

  deleteBatch(...args: Parameters<IBookingTenantEraser['deleteBatch']>): Promise<number> {
    this.maybeFail();
    return this.real.deleteBatch(...args);
  }

  hasRows(...args: Parameters<IBookingTenantEraser['hasRows']>): Promise<boolean> {
    return this.real.hasRows(...args);
  }

  private maybeFail(): void {
    if (!this.failWith || this.failWith.times <= 0) return;
    // `after` lets that many batches commit first: the failure then lands between two batches.
    if (this.passed < (this.failWith.after ?? 0)) {
      this.passed += 1;
      return;
    }
    this.failWith.times -= 1;
    throw Object.assign(new Error('injected failure'), { code: this.failWith.code });
  }
}

describe('the tenant purge, nine participants together (integration — real Postgres, outbox and purge kit)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: RoutingInMemoryEventBus;
  let relay: OutboxRelayService;
  let remove: OperatorDeleteTenantUseCase;
  let retry: RetryTenantPurgeUseCase;
  let fake: FakeBillingProvider;
  let revalidation: InMemoryFrontendRevalidationPort;
  const booking = new FlakyBookingEraser();
  const worlds: PurgeWorld[] = [];

  beforeAll(async () => {
    ({ app, ds, eventBus } = await createBillingIntegrationApp({
      withAllPurgeParticipants: true,
      useRealOutbox: true,
      outboxConfig: { OUTBOX_SWEEP_GRACE_SECONDS: 0 },
      overrideProviders: [
        { provide: SLEEPER, useValue: { wait: async () => undefined } },
        { provide: BOOKING_TENANT_ERASER, useValue: booking },
      ],
    }));
    booking.real = new TypeOrmBookingTenantEraserRepository(ds);
    relay = app.get(OutboxRelayService);
    remove = app.get(OperatorDeleteTenantUseCase);
    retry = app.get(RetryTenantPurgeUseCase);
    fake = app.get(FakeBillingProvider, { strict: false });
    revalidation = app.get(FRONTEND_REVALIDATION_PORT);
  });

  afterEach(() => {
    booking.reset();
    revalidation.failStrictTimes = 0;
  });

  afterAll(async () => {
    await deleteTenantRowsEverywhere(
      ds,
      worlds.map((world) => world.tenantId),
    );
    await app.close();
  });

  async function newWorld(options: Parameters<typeof seedPurgeWorld>[2] = {}): Promise<PurgeWorld> {
    const world = await seedPurgeWorld(app, ds, options);
    worlds.push(world);
    // The open charge exists at the fake provider, so the PROVIDER step has something to cancel.
    await bindChargeToFakeProvider(ds, fake, world.tenantId, world.billing.chargeIds[1]);
    return world;
  }

  // Delivers this tenant's own unpublished outbox rows, then what the handlers published in turn,
  // until quiet. Naming the ids keeps the sweep off rows another spec left in the shared database.
  async function drain(tenantId: string): Promise<void> {
    for (let round = 0; round < 40; round += 1) {
      const rows = await findOutboxRows(ds, { tenantIds: [tenantId] });
      const pending = rows.filter((row) => row.publishedAt === null).map((row) => row.id);
      if (pending.length === 0) return;
      await relay.relay(pending);
    }
    throw new Error('the outbox did not go quiet');
  }

  const request = (world: PurgeWorld) =>
    remove.execute({
      tenantId: world.tenantId,
      operator: OPERATOR,
      confirmSlug: world.slug,
      correlationId: 'corr-span',
    });

  const jobOf = async (tenantId: string) =>
    (
      (await ds.query(
        `SELECT "id", "status" FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`,
        [tenantId],
      )) as Array<{ id: string; status: string }>
    )[0];

  const stepOrder = async (tenantId: string): Promise<string[]> =>
    (
      (await ds.query(
        `SELECT "participant" FROM "billing"."tenant_purge_steps" WHERE "tenant_id" = $1 ORDER BY "completed_at", "participant"`,
        [tenantId],
      )) as Array<{ participant: string }>
    ).map((row) => row.participant);

  const snapshot = async (tenantId: string): Promise<Record<string, number>> => {
    const counts: Record<string, number> = {};
    for (const table of await tablesWithTenantId(ds)) {
      counts[table] = await countTenantRows(ds, table, tenantId);
    }
    return counts;
  };

  const tenantRowExists = async (tenantId: string): Promise<boolean> =>
    (await countTenantRows(ds, 'platform.tenants', tenantId)) === 1;

  const bookingRows = async (tenantId: string): Promise<number> =>
    Object.entries(await snapshot(tenantId))
      .filter(([table]) => table.startsWith('booking.'))
      .reduce((sum, [, count]) => sum + count, 0);

  // balance_expiry_log has no tenant_id: it is reached through its loyalty entries.
  const loyaltyEntryIds = async (tenantId: string): Promise<string[]> =>
    (
      (await ds.query(`SELECT "id" FROM "loyalty"."loyalty_entries" WHERE "tenant_id" = $1`, [
        tenantId,
      ])) as Array<{ id: string }>
    ).map((row) => row.id);

  const expiryLogRows = async (entryIds: string[]): Promise<number> =>
    (
      (await ds.query(
        `SELECT count(*)::int AS "n" FROM "loyalty"."balance_expiry_log" WHERE "entry_id" = ANY($1::uuid[])`,
        [entryIds],
      )) as Array<{ n: number }>
    )[0].n;

  const accountsOfSub = async (table: string, tenantId: string, sub: string): Promise<number> => {
    const [schema, name] = table.split('.');
    const [row] = (await ds.query(
      `SELECT count(*)::int AS "n" FROM "${schema}"."${name}" WHERE "tenant_id" = $1 AND "google_oauth_id" = $2`,
      [tenantId, sub],
    )) as Array<{ n: number }>;
    return row.n;
  };

  // The audit rows survive the purge with their payloads cleared; DELETE_TENANT keeps the fixed code.
  const expectAuditAnonymised = async (tenantId: string): Promise<void> => {
    const audit = (await ds.query(
      `SELECT "action", "payload" FROM "billing"."operator_audit" WHERE "tenant_id" = $1`,
      [tenantId],
    )) as Array<{ action: string; payload: Record<string, unknown> }>;
    expect(audit.map((row) => row.action)).toContain('DELETE_TENANT');
    for (const row of audit) {
      expect(row.payload).toEqual(
        row.action === 'DELETE_TENANT' ? { reason: 'OPERATOR_REQUEST' } : {},
      );
    }
  };

  const chargeRow = async (tenantId: string, chargeId: string) =>
    (
      (await ds.query(
        `SELECT "status", "provider_charge_id" AS "providerChargeId" FROM "billing"."charges" WHERE "tenant_id" = $1 AND "id" = $2`,
        [tenantId, chargeId],
      )) as Array<{ status: string; providerChargeId: string | null }>
    )[0];

  const subscriptionRow = async (tenantId: string) =>
    (
      (await ds.query(
        `SELECT "status", "purge_requested_at" AS "purgeRequestedAt" FROM "billing"."subscriptions" WHERE "tenant_id" = $1`,
        [tenantId],
      )) as Array<{ status: string; purgeRequestedAt: Date | null }>
    )[0];

  it('erases_every_context_and_keeps_the_documented_rows', async () => {
    const world = await newWorld();
    const before = await snapshot(world.tenantId);
    const entryIds = await loyaltyEntryIds(world.tenantId);
    expect(await expiryLogRows(entryIds)).toBeGreaterThan(0);

    await request(world);
    await drain(world.tenantId);

    expect((await jobOf(world.tenantId))?.status).toBe('COMPLETED');
    const after = await snapshot(world.tenantId);
    for (const table of Object.keys(before)) {
      if (table in KEPT_TABLES) continue;
      expect(after[table]).toBe(0);
    }
    expect(await expiryLogRows(entryIds)).toBe(0);
    expect(after['billing.charges']).toBe(before['billing.charges']);
    expect(after['billing.charge_lines']).toBe(before['billing.charge_lines']);
    expect(after['billing.subscriptions']).toBe(1);
    expect(await tenantRowExists(world.tenantId)).toBe(false);
  }, 120_000);

  it('a_second_tenant_with_the_same_kinds_of_rows_is_untouched', async () => {
    const world = await newWorld();
    const bystander = await newWorld();
    const bystanderBefore = await snapshot(bystander.tenantId);

    await request(world);
    await drain(world.tenantId);

    expect(await snapshot(bystander.tenantId)).toEqual(bystanderBefore);
    expect(await tenantRowExists(bystander.tenantId)).toBe(true);
    expect(await jobOf(bystander.tenantId)).toBeUndefined();
  }, 120_000);

  it('a_customer_and_a_staff_member_at_both_tenants_keep_the_other_tenants_rows', async () => {
    const world = await newWorld();
    const bystander = await newWorld({ sharedSub: world.sharedSub });
    const accounts = async (tenantId: string) => ({
      customer: await accountsOfSub('customer.customers', tenantId, world.sharedSub),
      staff: await accountsOfSub('staff.staff', tenantId, world.sharedSub),
    });
    expect(await accounts(world.tenantId)).toEqual({ customer: 1, staff: 1 });
    expect(await accounts(bystander.tenantId)).toEqual({ customer: 1, staff: 1 });

    await request(world);
    await drain(world.tenantId);

    expect(await accounts(world.tenantId)).toEqual({ customer: 0, staff: 0 });
    expect(await accounts(bystander.tenantId)).toEqual({ customer: 1, staff: 1 });
  }, 120_000);

  it('the_kept_rows_carry_the_documented_marks_and_the_completion_is_logged_once', async () => {
    const log = jest.spyOn(AppLogger.prototype, 'log').mockImplementation();
    try {
      const world = await newWorld();
      await request(world);
      await drain(world.tenantId);

      const completed = log.mock.calls.filter(([message]) => message === 'tenant_purge_completed');
      expect(completed).toHaveLength(1);
      expect(completed[0][1]).toMatchObject({
        tenantId: world.tenantId,
        reason: 'OPERATOR_REQUEST',
        correlationId: 'corr-span',
      });
      expect((await subscriptionRow(world.tenantId)).purgeRequestedAt).not.toBeNull();
      await expectAuditAnonymised(world.tenantId);
    } finally {
      log.mockRestore();
    }
  }, 120_000);

  it('the_data_map_covers_every_table_with_a_tenant_id_in_every_schema', async () => {
    // The migrated database is the source, so a table created by any means is seen: a new table
    // fails this until a participant erases it or the map lists it as kept.
    const doc = readFileSync(
      resolve(
        __dirname,
        '../../../../../../../docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md',
      ),
      'utf8',
    );
    const named = new Set([...doc.matchAll(/`([a-z_]+(?:\.[a-z_]+)?)`/g)].map((match) => match[1]));
    const tables = await tablesWithTenantId(ds);
    // A bare name stands for its table only when no other schema has a table of that name.
    const unnamed = tables.filter((table) => {
      const name = table.split('.')[1];
      const unique = tables.filter((other) => other.split('.')[1] === name).length === 1;
      return !named.has(table) && !(unique && named.has(name));
    });
    expect(unnamed).toEqual([]);
    // balance_expiry_log has no tenant_id, so only the map can know it.
    expect(named.has('balance_expiry_log')).toBe(true);
  });

  it('every_data_map_table_is_seeded_or_listed', async () => {
    const world = await newWorld();

    for (const table of await tablesWithTenantId(ds)) {
      const rows = await countTenantRows(ds, table, world.tenantId);
      if (rows === 0) expect(NOT_SEEDED).toHaveProperty([table]);
      else expect(NOT_SEEDED).not.toHaveProperty([table]);
    }
  });

  it('the_platform_root_runs_only_after_the_eight_and_last', async () => {
    const world = await newWorld();

    await request(world);
    await drain(world.tenantId);

    const order = await stepOrder(world.tenantId);
    expect(order).toHaveLength(9);
    expect(order[8]).toBe('PLATFORM');
    // The slug is free the moment the root step ends: a new tenant takes it.
    const tenants = app.select(PlatformModule).get<ITenantRepository>(TENANT_REPOSITORY, {
      strict: true,
    });
    const reborn = new TenantBuilder().withSlug(world.slug).build();
    await tenants.save(reborn);
    worlds.push({ ...world, tenantId: reborn.id });
  }, 120_000);

  it('every_anonymise_rule_holds', async () => {
    const world = await newWorld();
    await request(world);
    await drain(world.tenantId);

    const [account] = await ds.query(
      `SELECT "tax_id_type", "tax_id", "legal_name", "billing_email", "address", "auto_billing_label",
              "terms_accepted_by" FROM "billing"."billing_accounts" WHERE "tenant_id" = $1`,
      [world.tenantId],
    );
    expect(Object.values(account).every((value) => value === null)).toBe(true);
    const links = await ds.query(
      `SELECT "payment_url", "payment_url_expires_at", "receipt_url" FROM "billing"."charges" WHERE "tenant_id" = $1`,
      [world.tenantId],
    );
    expect(
      links.every((row: Record<string, unknown>) => Object.values(row).every((v) => v === null)),
    ).toBe(true);
    await expectAuditAnonymised(world.tenantId);
  }, 120_000);

  it('a_permanent_failure_of_booking_fails_the_job_at_once_and_retry_completes_it', async () => {
    const world = await newWorld();
    booking.failWith = { code: '23503', times: 1 };

    await request(world);
    await drain(world.tenantId);

    expect((await jobOf(world.tenantId))?.status).toBe('FAILED');
    expect(await stepOrder(world.tenantId)).not.toContain('BOOKING');
    expect(await stepOrder(world.tenantId)).not.toContain('PLATFORM');
    expect(await tenantRowExists(world.tenantId)).toBe(true);

    await retry.execute({
      tenantId: world.tenantId,
      operator: OPERATOR,
      correlationId: 'corr-retry',
    });
    await drain(world.tenantId);

    expect((await jobOf(world.tenantId))?.status).toBe('COMPLETED');
    expect(await stepOrder(world.tenantId)).toHaveLength(9);
    await expectAuditAnonymised(world.tenantId);
    const roots = await findOutboxRows(ds, {
      tenantIds: [world.tenantId],
      eventName: 'TenantPurgeRootRequested',
    });
    expect(roots).toHaveLength(1);
  }, 120_000);

  it('a_crash_between_batches_resumes_at_the_last_committed_batch', async () => {
    const world = await newWorld();
    const bookingBefore = await bookingRows(world.tenantId);
    // One batch commits, the next throws: the crash lands between two batches.
    booking.failWith = { code: '55P03', times: 1, after: 1 };

    await request(world);
    await drain(world.tenantId);
    expect((await jobOf(world.tenantId))?.status).toBe('IN_PROGRESS');
    const midway = await bookingRows(world.tenantId);
    expect(midway).toBeGreaterThan(0);
    expect(midway).toBeLessThan(bookingBefore);

    const job = await jobOf(world.tenantId);
    await eventBus.publish(
      new TenantPurgeRequestedEventBuilder()
        .withTenantId(world.tenantId)
        .withPurgeJobId(job!.id)
        .build(),
    );
    await drain(world.tenantId);

    expect((await jobOf(world.tenantId))?.status).toBe('COMPLETED');
    expect(await bookingRows(world.tenantId)).toBe(0);
    expect((await stepOrder(world.tenantId)).filter((step) => step === 'BOOKING')).toHaveLength(1);
  }, 120_000);

  it('a_stalled_job_is_retried_by_hand_including_a_lost_root_request', async () => {
    const world = await newWorld();
    revalidation.failStrictTimes = 1;

    await request(world);
    await drain(world.tenantId);
    expect((await jobOf(world.tenantId))?.status).toBe('IN_PROGRESS');
    expect(await stepOrder(world.tenantId)).toHaveLength(8);
    await ds.query(
      `UPDATE "billing"."tenant_purge_jobs" SET "updated_at" = now() - interval '2 hours' WHERE "tenant_id" = $1`,
      [world.tenantId],
    );
    await ds.query(
      `UPDATE "shared"."tenant_purge_work" SET "updated_at" = now() - interval '2 hours' WHERE "tenant_id" = $1`,
      [world.tenantId],
    );

    const result = await retry.execute({
      tenantId: world.tenantId,
      operator: OPERATOR,
      correlationId: 'corr-retry',
    });
    await drain(world.tenantId);

    expect(result.phase).toBe('ROOT');
    expect((await jobOf(world.tenantId))?.status).toBe('COMPLETED');
  }, 120_000);

  it('a_redelivered_event_and_a_repeated_delete_after_completion_change_nothing', async () => {
    const world = await newWorld();
    await request(world);
    // The real outbox delivers inline after the commit, so the whole purge ran inside the request.
    await drain(world.tenantId);
    const job = await jobOf(world.tenantId);
    const stepsBefore = await stepOrder(world.tenantId);
    const outboxBefore = (await findOutboxRows(ds, { tenantIds: [world.tenantId] })).length;

    await eventBus.publish(
      new TenantPurgeRequestedEventBuilder()
        .withTenantId(world.tenantId)
        .withPurgeJobId(job!.id)
        .build(),
    );
    await drain(world.tenantId);

    expect((await jobOf(world.tenantId))?.status).toBe('COMPLETED');
    expect(await stepOrder(world.tenantId)).toEqual(stepsBefore);
    expect(await findOutboxRows(ds, { tenantIds: [world.tenantId] })).toHaveLength(outboxBefore);
    // The tenant is gone: a repeated delete is "not found", never a second job.
    await expect(request(world)).rejects.toBeInstanceOf(BillingTenantNotFoundError);
    expect(
      (await ds.query(`SELECT 1 FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`, [
        world.tenantId,
      ])) as unknown[],
    ).toHaveLength(1);
  }, 120_000);

  it('a_stale_cached_access_answer_still_denies_a_purging_tenant', async () => {
    const world = await newWorld();
    const access = app.get<TenantAccessPort>(TENANT_ACCESS_PORT);
    expect(await access.getAccess(world.tenantId)).toMatchObject({ operational: false });
    expect((await access.getAccess(world.tenantId)).purging).toBeUndefined();

    await request(world);

    expect(await access.getAccess(world.tenantId)).toMatchObject({
      operational: false,
      purging: true,
    });
  });

  it('the_24_hour_refusal_holds_for_every_suspension_reason', async () => {
    for (const reason of [
      'NON_PAYMENT',
      'CANCELED',
      'PAYMENT_REVERSED',
      'OPERATOR',
      'SELF_DISCARD',
    ]) {
      const world = await newWorld({ suspendedForHours: 24 - 0.01, suspensionReason: reason });
      await expect(request(world)).rejects.toMatchObject({ name: 'PurgeNotAllowedError' });
      expect(await jobOf(world.tenantId)).toBeUndefined();
    }
  });

  it('a_duplicate_request_creates_one_job', async () => {
    const world = await newWorld();

    await Promise.allSettled([request(world), request(world)]);
    await drain(world.tenantId);

    const jobs = (await ds.query(
      `SELECT "status" FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`,
      [world.tenantId],
    )) as Array<{ status: string }>;
    expect(jobs).toHaveLength(1);
    expect(jobs[0].status).toBe('COMPLETED');
  }, 120_000);

  it('a_redelivered_event_cannot_restore_the_raw_input', async () => {
    const world = await newWorld();
    await request(world);
    await drain(world.tenantId);
    const job = await jobOf(world.tenantId);

    await eventBus.publish(
      new TenantPurgeRequestedEventBuilder()
        .withTenantId(world.tenantId)
        .withPurgeJobId(job!.id)
        .build(),
    );
    await drain(world.tenantId);

    await expectAuditAnonymised(world.tenantId);
    const [account] = await ds.query(
      `SELECT "legal_name", "billing_email", "tax_id" FROM "billing"."billing_accounts" WHERE "tenant_id" = $1`,
      [world.tenantId],
    );
    expect(Object.values(account).every((value) => value === null)).toBe(true);
  }, 120_000);

  it('a_late_event_after_the_participant_finished_recreates_nothing', async () => {
    const world = await newWorld();
    await request(world);
    await drain(world.tenantId);

    // A webhook for a charge the PROVIDER step cancelled arrives after the purge completed.
    await app.get(ApplyChargeFactService, { strict: false }).execute({
      tenantId: world.tenantId,
      chargeId: world.billing.chargeIds[1],
      fact: PAID,
      recipientEmail: 'billing@example.test',
      correlationId: 'corr-late',
    });

    // The payment may add a kept row (an outbox event); no erased table gets a row back.
    const after = await snapshot(world.tenantId);
    for (const table of Object.keys(after)) {
      if (table in KEPT_TABLES) continue;
      expect({ table, rows: after[table] }).toEqual({ table, rows: 0 });
    }
    expect(await tenantRowExists(world.tenantId)).toBe(false);
  }, 120_000);

  it('an_ambiguous_invoice_resolves_before_provider_cancellation', async () => {
    const world = await newWorld();
    const chargeId = world.billing.chargeIds[1];
    const providerChargeId = (await chargeRow(world.tenantId, chargeId)).providerChargeId!;
    // The creation call timed out: the provider holds the invoice, the charge never stored its id.
    await ds.query(
      `UPDATE "billing"."charges"
          SET "provider_charge_id" = NULL, "provider_creation_status" = 'PENDING',
              "provider_creation_attempts" = 1,
              "provider_creation_last_attempt_at" = now() - interval '1 hour'
        WHERE "tenant_id" = $1 AND "id" = $2`,
      [world.tenantId, chargeId],
    );

    await request(world);
    await drain(world.tenantId);

    expect((await jobOf(world.tenantId))?.status).toBe('COMPLETED');
    const charge = await chargeRow(world.tenantId, chargeId);
    expect(charge.providerChargeId).toBe(providerChargeId);
    expect((await fake.fetchChargeStatus(providerChargeId)).state).toBe('CANCELED');
  }, 120_000);

  it('a_real_payment_recovery_during_the_purge_keeps_the_subscription_untouched', async () => {
    const warn = jest.spyOn(AppLogger.prototype, 'warn').mockImplementation();
    try {
      const world = await newWorld();
      const chargeId = world.billing.chargeIds[1];
      const providerChargeId = (await chargeRow(world.tenantId, chargeId)).providerChargeId!;
      const subscriptionBefore = await subscriptionRow(world.tenantId);
      // The customer paid at the provider before the purge reached the charge.
      fake.simulatePayment(providerChargeId, 'PIX');

      await request(world);
      await drain(world.tenantId);

      expect((await jobOf(world.tenantId))?.status).toBe('COMPLETED');
      expect((await chargeRow(world.tenantId, chargeId)).status).toBe('PAID');
      const subscriptionAfter = await subscriptionRow(world.tenantId);
      expect(subscriptionAfter.status).toBe(subscriptionBefore.status);
      expect(subscriptionAfter.purgeRequestedAt).not.toBeNull();
      expect(
        warn.mock.calls.filter(([message]) => String(message).startsWith('billing_payment_during')),
      ).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  }, 120_000);

  it('the_seven_day_warning_wording_for_operator_and_payment_suspensions', async () => {
    const sweep = app.get(SweepTenantPurgeUseCase, { strict: false });
    const warnings: Array<Record<string, unknown>> = [];
    for (const reason of ['NON_PAYMENT', 'OPERATOR']) {
      const world = await newWorld({ suspendedForHours: 176 * 24, suspensionReason: reason });

      const result = await sweep.execute({ tenantId: world.tenantId, correlationId: 'corr-sweep' });

      expect(result.outcome).toBe('WARNED');
      const [row] = await findOutboxRows(ds, {
        tenantIds: [world.tenantId],
        eventName: 'TenantPurgeWarning',
      });
      warnings.push(row.payload.data);
    }
    // One text for every reason: the event carries the date and the lead time, never why.
    expect(Object.keys(warnings[0]).sort()).toEqual(Object.keys(warnings[1]).sort());
    expect(Object.keys(warnings[0])).not.toContain('reason');
    expect(warnings.map((data) => data['daysBefore'])).toEqual([7, 7]);
  }, 120_000);

  it('the_first_poll_of_a_finished_job_is_terminal', async () => {
    const list = app.get(ListOperatorAccountsUseCase, { strict: false });
    const world = await newWorld();
    await request(world);
    await drain(world.tenantId);

    const exact = await list.execute({ tenantId: world.tenantId, limit: 10, offset: 0 });

    expect(exact.items).toHaveLength(1);
    expect(exact.items[0].purgeJob).toMatchObject({
      status: 'COMPLETED',
      completedParticipants: 9,
      totalParticipants: 9,
      stalled: false,
    });
    expect(exact.items[0].canDelete).toBe(false);
    // The ordinary list no longer shows the purged tenant.
    const ordinary = await list.execute({ limit: 100, offset: 0 });
    expect(ordinary.items.map((item) => item.tenantId)).not.toContain(world.tenantId);
  }, 120_000);
});
