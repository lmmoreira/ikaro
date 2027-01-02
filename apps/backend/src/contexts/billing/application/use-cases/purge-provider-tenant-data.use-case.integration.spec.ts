// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdvanceableClock } from '../../../../shared/infrastructure/clock/advanceable-clock.adapter';
import { SLEEPER } from '../../../../shared/ports/sleeper.port';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { deleteOutboxRows } from '../../../../test/utils/outbox-rows';
import {
  bindChargeToFakeProvider,
  deleteBillingTenantRows,
  seedBillingTenant,
  snapshotBillingTenant,
  type SeededBillingTenant,
} from '../../../../test/utils/seed-billing-tenant';
import { PURGE_PROVIDER_MAX_ATTEMPTS } from '../../domain/billing-constants';
import { FakeBillingProvider } from '../../infrastructure/providers/fake-billing.provider';
import { PurgeProviderTenantDataUseCase } from './purge-provider-tenant-data.use-case';

// The real use case over the real kit, locks and `billing` schema, with the fake provider behind the
// real registry. The sleeper moves the app's advanceable clock instead of waiting, so the backoff
// costs no real time.
describe('PurgeProviderTenantDataUseCase (integration — real Postgres, purge kit and fake provider)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: PurgeProviderTenantDataUseCase;
  let fake: FakeBillingProvider;
  let clock: AdvanceableClock;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp({
      withBillingPurge: true,
      useRealOutbox: true,
      overrideProviders: [
        {
          provide: SLEEPER,
          useValue: { wait: async (ms: number) => clock.advanceBy(ms) },
        },
      ],
    }));
    useCase = app.get(PurgeProviderTenantDataUseCase);
    fake = app.get(FakeBillingProvider, { strict: false });
    clock = app.get(AdvanceableClock, { strict: false });
  });

  afterEach(() => {
    fake.stopFailing();
    clock.reset();
  });

  afterAll(async () => {
    await deleteOutboxRows(ds, tenantIds);
    await deleteBillingTenantRows(ds, tenantIds);
    await app.close();
  });

  const seed = async (): Promise<SeededBillingTenant & { pendingProviderId: string }> => {
    const seeded = await seedBillingTenant(ds);
    tenantIds.push(seeded.tenantId);
    // charge 0 is PAID, charge 1 is open: only the open one needs to exist at the provider.
    const pendingProviderId = await bindChargeToFakeProvider(
      ds,
      fake,
      seeded.tenantId,
      seeded.chargeIds[1],
    );
    return { ...seeded, pendingProviderId };
  };

  const run = (seeded: SeededBillingTenant) =>
    useCase.execute({
      tenantId: seeded.tenantId,
      purgeJobId: seeded.jobId,
      correlationId: 'corr-s11',
      reason: 'OPERATOR_REQUEST',
    });
  const workRow = async (seeded: SeededBillingTenant) => {
    const [row] = await ds.query(
      `SELECT "counts", "result", "completed_at" FROM "shared"."tenant_purge_work"
        WHERE "tenant_id" = $1 AND "job_id" = $2 AND "participant" = 'PROVIDER'`,
      [seeded.tenantId, seeded.jobId],
    );
    return row as { counts: Record<string, number>; result: Record<string, unknown> | null };
  };
  const chargeRow = async (id: string) =>
    (
      await ds.query(
        `SELECT "status", "provider_cancel_pending" AS "pending" FROM "billing"."charges" WHERE "id" = $1`,
        [id],
      )
    )[0] as { status: string; pending: boolean };

  it('cancels the open charge locally and at the provider, keeps the paid one, the customer and every other row', async () => {
    const seeded = await seed();
    const before = await snapshotBillingTenant(ds, seeded.tenantId);
    const identity = {
      name: 'Lava Rápido',
      email: 'billing@example.test',
      taxId: '11144477735',
      taxIdType: 'CPF' as const,
      accountId: 'account-1',
      countryCode: 'BR',
      address: null,
    };
    const { providerCustomerId } = await fake.ensureCustomer(seeded.tenantId, identity, null);

    expect(await run(seeded)).toEqual({ status: 'COMPLETED' });

    expect(await chargeRow(seeded.chargeIds[1])).toEqual({ status: 'CANCELED', pending: false });
    expect((await chargeRow(seeded.chargeIds[0])).status).toBe('PAID');
    expect(fake.charges.get(seeded.pendingProviderId)?.state).toBe('CANCELED');
    // The provider customer is kept: the step has no call that could remove it, and it still resolves.
    expect(fake.customerNameOf(providerCustomerId)).toBe(identity.name);
    const after = await snapshotBillingTenant(ds, seeded.tenantId);
    expect(after.account).toEqual(before.account);
    expect(after.registrations).toBe(before.registrations);
    expect(after.audit).toEqual(before.audit);
    expect(after.chargeFacts.map((f) => f['id'])).toEqual(before.chargeFacts.map((f) => f['id']));
    expect((await workRow(seeded)).counts).toMatchObject({
      found: 1,
      cancelled: 1,
      paid: 0,
      unresolved: 0,
    });
  });

  it('never touches another tenant’s open charge', async () => {
    const mine = await seed();
    const other = await seed();

    await run(mine);

    expect((await chargeRow(other.chargeIds[1])).status).toBe('PENDING');
    expect(fake.charges.get(other.pendingProviderId)?.state).not.toBe('CANCELED');
  });

  it('a provider that stays down: exactly N attempts, the warning, the charge cancelled locally and flagged, the job still completes', async () => {
    const seeded = await seed();
    fake.failCalls('UNAVAILABLE');
    const callsBefore = fake.cancelCalls;

    // The 30 s of backoff leave too little of the delivery's budget for the last pass, so the kit
    // continues it: the bus redelivers at once and finishes the step, so this call may be the replay.
    let outcome = await run(seeded);
    for (let delivery = 0; outcome.status === 'CONTINUED' && delivery < 5; delivery += 1) {
      outcome = await run(seeded);
    }
    expect(['COMPLETED', 'REPLAYED']).toContain(outcome.status);

    expect(fake.cancelCalls - callsBefore).toBe(PURGE_PROVIDER_MAX_ATTEMPTS);
    expect(await chargeRow(seeded.chargeIds[1])).toEqual({ status: 'CANCELED', pending: true });
    const row = await workRow(seeded);
    expect(row.counts).toMatchObject({ found: 1, cancelled: 0, paid: 0, unresolved: 1 });
    expect(row.result?.['metadata']).toMatchObject({
      warning: 'OPEN_CHARGES_NOT_CANCELLED',
      chargeIds: [seeded.chargeIds[1]],
      totalUnresolved: 1,
    });
  });

  it('a payment that landed at the provider is applied as the payment: PAID, counted paid, no warning', async () => {
    const seeded = await seed();
    fake.simulatePayment(seeded.pendingProviderId, 'PIX');

    await run(seeded);

    expect((await chargeRow(seeded.chargeIds[1])).status).toBe('PAID');
    const row = await workRow(seeded);
    expect(row.counts).toMatchObject({ found: 1, cancelled: 0, paid: 1, unresolved: 0 });
    expect(row.result?.['metadata'] ?? null).toBeNull();
  });

  it('a redelivery after completion replays: no second provider call', async () => {
    const seeded = await seed();
    await run(seeded);
    const calls = fake.cancelCalls;

    expect(await run(seeded)).toEqual({ status: 'REPLAYED' });
    expect(fake.cancelCalls).toBe(calls);
  });
});
