// @tier critical

import { INestApplication } from '@nestjs/common';
import { CURRENT_TERMS_VERSION } from '@ikaro/types';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { PURGE_BATCH_SIZE } from '../../../../shared/purge/tenant-purge-kit.constants';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';
import {
  deleteBillingTenantRows,
  deleteSignupRegistrationsOf,
  seedBillingTenant,
  snapshotBillingTenant,
  type SeededBillingTenant,
} from '../../../../test/utils/seed-billing-tenant';
import { ApplyChargeFactService } from '../services/apply-charge-fact.service';
import { GetSignupEligibilityUseCase } from './get-signup-eligibility.use-case';
import { PurgeBillingTenantDataUseCase } from './purge-billing-tenant-data.use-case';
import { ReserveSignupRegistrationUseCase } from './reserve-signup-registration.use-case';

const OTHER_CNPJ = '11222333000181';

// The real use case over the real kit and the real `billing` schema: it proves what the step
// changes and what it keeps, the batch loop past one batch, that another tenant is never touched,
// that the trial rules free the same person after the purge and that a late payment cannot put a
// receipt link back.
describe('PurgeBillingTenantDataUseCase (integration — real Postgres and purge kit)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: PurgeBillingTenantDataUseCase;
  const tenantIds: string[] = [];
  const googleSubs: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp({
      withBillingPurge: true,
      useRealOutbox: true,
    }));
    useCase = app.get(PurgeBillingTenantDataUseCase);
  });

  afterAll(async () => {
    await deleteOutboxRows(ds, tenantIds);
    await deleteSignupRegistrationsOf(ds, googleSubs);
    await deleteBillingTenantRows(ds, tenantIds);
    await app.close();
  });

  const seed = async (options: Parameters<typeof seedBillingTenant>[1] = {}) => {
    const seeded = await seedBillingTenant(ds, options);
    tenantIds.push(seeded.tenantId);
    return seeded;
  };

  const run = (seeded: SeededBillingTenant) =>
    useCase.execute({
      tenantId: seeded.tenantId,
      purgeJobId: seeded.jobId,
      correlationId: 'corr-s12',
      reason: 'OPERATOR_REQUEST',
    });

  it('anonymises the account, deletes the registration, scrubs the links and keeps every fiscal row', async () => {
    const seeded = await seed();
    const before = await snapshotBillingTenant(ds, seeded.tenantId);

    expect(await run(seeded)).toEqual({ status: 'COMPLETED' });

    const after = await snapshotBillingTenant(ds, seeded.tenantId);
    expect(after.registrations).toBe(0);
    expect(after.account).toEqual({
      ...before.account,
      tax_id_type: null,
      tax_id: null,
      legal_name: null,
      billing_email: null,
      address: null,
      auto_billing_label: null,
      terms_accepted_by: null,
    });
    // The provider ids, the auto-billing state and the terms version and date survive.
    expect(after.account).toMatchObject({
      provider: 'ASAAS',
      provider_customer_id: before.account?.['provider_customer_id'],
      terms_version: 'v1',
    });
    expect(after.chargeFacts).toEqual(before.chargeFacts);
    expect(after.chargeLines).toEqual(before.chargeLines);
    expect(after.subscription).toEqual(before.subscription);
    expect(after.purgeJobs).toBe(1);
    expect(after.chargeLinks.every((row) => row['payment_url'] === null)).toBe(true);
    expect(after.chargeLinks.every((row) => row['payment_url_expires_at'] === null)).toBe(true);
    expect(after.chargeLinks.every((row) => row['receipt_url'] === null)).toBe(true);
    const completions = await findOutboxRows(ds, {
      tenantIds: [seeded.tenantId],
      eventName: 'TenantPurgeContextCompleted',
    });
    expect(completions).toHaveLength(1);
    expect(completions[0].payload.data).toMatchObject({
      participant: 'BILLING',
      purgeJobId: seeded.jobId,
      counts: { signup_registrations: 1, billing_accounts: 1, operator_audit: 2, charges: 2 },
    });
    expect(completions[0].payload['correlationId']).toBe('corr-s12');
  });

  it('keeps the audit rows and blanks their payload, except DELETE_TENANT which keeps only the fixed code', async () => {
    const seeded = await seed();
    const before = await snapshotBillingTenant(ds, seeded.tenantId);

    await run(seeded);

    const after = await snapshotBillingTenant(ds, seeded.tenantId);
    expect(
      after.audit.map((row) => [row['id'], row['actor'], row['action'], row['occurred_at']]),
    ).toEqual(
      before.audit.map((row) => [row['id'], row['actor'], row['action'], row['occurred_at']]),
    );
    const payloads = Object.fromEntries(after.audit.map((row) => [row['action'], row['payload']]));
    expect(payloads).toEqual({
      GRACE: {},
      RETRY_PURGE: {},
      DELETE_TENANT: { reason: 'OPERATOR_REQUEST' },
    });
    expect(JSON.stringify(after.audit)).not.toContain('maria@example.com');
  });

  // Negative guarantee, pinned: the webhook inbox holds no personal data and its dedupe protects
  // against a late provider retry.
  it("leaves the tenant's provider events byte for byte unchanged", async () => {
    const seeded = await seed();
    const before = await snapshotBillingTenant(ds, seeded.tenantId);
    expect(before.providerEvents).toHaveLength(2);

    await run(seeded);

    expect((await snapshotBillingTenant(ds, seeded.tenantId)).providerEvents).toEqual(
      before.providerEvents,
    );
  });

  it('changes nothing on a second delivery: the completed work is replayed', async () => {
    const seeded = await seed();
    await run(seeded);
    const afterFirst = await snapshotBillingTenant(ds, seeded.tenantId);

    expect(await run(seeded)).toEqual({ status: 'REPLAYED' });

    expect(await snapshotBillingTenant(ds, seeded.tenantId)).toEqual(afterFirst);
  });

  it('finishes a tenant with more charges than one batch', async () => {
    const seeded = await seed({ extraCharges: PURGE_BATCH_SIZE + 20 });

    expect(await run(seeded)).toEqual({ status: 'COMPLETED' });

    const after = await snapshotBillingTenant(ds, seeded.tenantId);
    expect(after.chargeLinks).toHaveLength(PURGE_BATCH_SIZE + 22);
    expect(after.chargeLinks.every((row) => row['payment_url'] === null)).toBe(true);
    const [completion] = await findOutboxRows(ds, {
      tenantIds: [seeded.tenantId],
      eventName: 'TenantPurgeContextCompleted',
    });
    expect(completion.payload.data['counts']).toMatchObject({ charges: PURGE_BATCH_SIZE + 22 });
  });

  describe('trial eligibility (UC-127 A3)', () => {
    const reserve = (googleSub: string, taxId: string) =>
      app.get(ReserveSignupRegistrationUseCase).execute({
        source: 'SELF_SIGNUP',
        googleSub,
        countryCode: 'BR',
        taxId,
        termsVersion: CURRENT_TERMS_VERSION,
      });

    it('lets the same Google account and the same tax id start a new trial after the purge', async () => {
      const seeded = await seed({ taxId: '12345678000195' });
      const newSub = `sub-${uuidv7()}`;
      googleSubs.push(newSub, seeded.googleSub);
      const eligibility = app.get(GetSignupEligibilityUseCase);
      expect((await eligibility.execute({ googleSub: seeded.googleSub })).trialAvailable).toBe(
        false,
      );
      expect((await reserve(newSub, seeded.taxId)).trialAvailable).toBe(false);

      await run(seeded);

      expect((await eligibility.execute({ googleSub: seeded.googleSub })).trialAvailable).toBe(
        true,
      );
      expect((await reserve(newSub, seeded.taxId)).trialAvailable).toBe(true);
    });

    it("still blocks a tax id that another, unpurged tenant's unpaid account holds", async () => {
      const purged = await seed({ taxId: '12345678000195' });
      const other = await seed({ taxId: OTHER_CNPJ });
      const newSub = `sub-${uuidv7()}`;
      googleSubs.push(newSub, purged.googleSub, other.googleSub);

      await run(purged);

      expect((await reserve(newSub, other.taxId)).trialAvailable).toBe(false);
    });
  });

  it('cannot put a receipt link back: a payment that lands after the step stores none', async () => {
    const seeded = await seed();
    await run(seeded);
    const [, pendingCharge] = seeded.chargeIds;

    await app.get(ApplyChargeFactService).execute({
      tenantId: seeded.tenantId,
      chargeId: pendingCharge,
      fact: {
        type: 'PAID',
        method: 'PIX',
        paidAt: new Date(),
        receiptUrl: 'https://receipt.example.test/late',
      },
      recipientEmail: 'maria@example.com',
      correlationId: 'corr-late-payment',
    });

    const after = await snapshotBillingTenant(ds, seeded.tenantId);
    const stored = after.chargeLinks.find((row) => row['id'] === pendingCharge);
    expect(stored?.['receipt_url']).toBeNull();
    expect(after.chargeFacts.find((row) => row['id'] === pendingCharge)?.['status']).toBe('PAID');
  });

  it("never touches another tenant's rows or columns", async () => {
    const purged = await seed();
    const other = await seed({ taxId: OTHER_CNPJ });
    const before = await snapshotBillingTenant(ds, other.tenantId);

    await run(purged);

    expect(await snapshotBillingTenant(ds, other.tenantId)).toEqual(before);
    expect(await findOutboxRows(ds, { tenantIds: [other.tenantId] })).toEqual([]);
    expect(before.account).toMatchObject({ tax_id: OTHER_CNPJ, legal_name: 'Maria Silva LTDA' });
  });
});
