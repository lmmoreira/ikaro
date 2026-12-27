import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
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
import { OperatorDeleteTenantUseCase } from './operator-delete-tenant.use-case';
import { RetryTenantPurgeUseCase } from './retry-tenant-purge.use-case';
import type { IBookingTenantEraser } from '../../../booking/application/ports/booking-tenant-eraser.port';

const OPERATOR = '0192f5a0-0000-7000-8000-0000000000a1';

// A BOOKING eraser that delegates to the real one and, when told, fails the way the database does:
// class 23 (an integrity error: permanent) or 55P03 (lock not available: transient).
class FlakyBookingEraser implements IBookingTenantEraser {
  real!: IBookingTenantEraser;
  failWith: { code: string; times: number } | null = null;

  deleteBatch(...args: Parameters<IBookingTenantEraser['deleteBatch']>): Promise<number> {
    this.maybeFail();
    return this.real.deleteBatch(...args);
  }

  hasRows(...args: Parameters<IBookingTenantEraser['hasRows']>): Promise<boolean> {
    return this.real.hasRows(...args);
  }

  private maybeFail(): void {
    if (!this.failWith || this.failWith.times <= 0) return;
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
    booking.failWith = null;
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

  // Delivers every unpublished outbox row, then what the handlers published in turn, until quiet.
  async function drain(tenantId: string): Promise<void> {
    for (let round = 0; round < 40; round += 1) {
      await relay.relay();
      const rows = await findOutboxRows(ds, { tenantIds: [tenantId] });
      if (rows.every((row) => row.publishedAt !== null)) return;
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

  it('erases_every_context_and_keeps_the_documented_rows', async () => {
    const world = await newWorld();
    const bystander = await newWorld({ sharedSub: world.sharedSub });
    const before = await snapshot(world.tenantId);
    const bystanderBefore = await snapshot(bystander.tenantId);

    await request(world);
    await drain(world.tenantId);

    expect((await jobOf(world.tenantId))?.status).toBe('COMPLETED');
    const after = await snapshot(world.tenantId);
    for (const table of Object.keys(before)) {
      if (table in KEPT_TABLES) continue;
      expect(after[table]).toBe(0);
    }
    expect(after['billing.charges']).toBe(before['billing.charges']);
    expect(after['billing.charge_lines']).toBe(before['billing.charge_lines']);
    expect(after['billing.subscriptions']).toBe(1);
    expect(await tenantRowExists(world.tenantId)).toBe(false);
    // Tenant isolation: the second tenant, and the person who is a customer and staff at both.
    expect(await snapshot(bystander.tenantId)).toEqual(bystanderBefore);
    expect(await tenantRowExists(bystander.tenantId)).toBe(true);
  }, 120_000);

  it('the_data_map_covers_every_table_with_a_tenant_id_in_every_schema', async () => {
    // A new schema with a tenant_id table has no purge participant yet: this fails until it has one
    // and the data map (docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md) lists it.
    const schemas = new Set((await tablesWithTenantId(ds)).map((table) => table.split('.')[0]));
    expect([...schemas].sort()).toEqual([
      'billing',
      'booking',
      'customer',
      'loyalty',
      'notification',
      'platform',
      'shared',
      'staff',
    ]);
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
    const audit = (await ds.query(
      `SELECT "action", "payload" FROM "billing"."operator_audit" WHERE "tenant_id" = $1`,
      [world.tenantId],
    )) as Array<{ action: string; payload: Record<string, unknown> }>;
    expect(audit.length).toBeGreaterThan(0);
    for (const row of audit) {
      expect(row.payload).toEqual(
        row.action === 'DELETE_TENANT' ? { reason: 'OPERATOR_REQUEST' } : {},
      );
    }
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
    const roots = await findOutboxRows(ds, {
      tenantIds: [world.tenantId],
      eventName: 'TenantPurgeRootRequested',
    });
    expect(roots).toHaveLength(1);
  }, 120_000);

  it('a_crash_between_batches_resumes_when_the_request_is_redelivered', async () => {
    const world = await newWorld();
    booking.failWith = { code: '55P03', times: 1 };

    await request(world);
    await drain(world.tenantId);
    expect((await jobOf(world.tenantId))?.status).toBe('IN_PROGRESS');

    const job = await jobOf(world.tenantId);
    await eventBus.publish(
      new TenantPurgeRequestedEventBuilder()
        .withTenantId(world.tenantId)
        .withPurgeJobId(job!.id)
        .build(),
    );
    await drain(world.tenantId);

    expect((await jobOf(world.tenantId))?.status).toBe('COMPLETED');
  }, 120_000);

  it('a_stalled_job_with_the_root_phase_unfinished_is_retried_by_hand', async () => {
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

    expect(job?.status).toBe('COMPLETED');
    expect(await stepOrder(world.tenantId)).toEqual(stepsBefore);
    expect((await findOutboxRows(ds, { tenantIds: [world.tenantId] })).length).toBe(outboxBefore);
    // The tenant is gone: a repeated delete is "not found", never a second job.
    await expect(request(world)).rejects.toBeInstanceOf(BillingTenantNotFoundError);
    expect(
      (await ds.query(`SELECT 1 FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`, [
        world.tenantId,
      ])) as unknown[],
    ).toHaveLength(1);
  }, 120_000);

  it('a_cached_suspended_answer_is_replaced_by_the_purging_denial_at_the_request', async () => {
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
});
