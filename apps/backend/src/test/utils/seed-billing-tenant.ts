import { DataSource } from 'typeorm';
import { BillingAccountEntity } from '../../contexts/billing/infrastructure/entities/billing-account.entity';
import { ChargeEntity } from '../../contexts/billing/infrastructure/entities/charge.entity';
import { ChargeLineEntity } from '../../contexts/billing/infrastructure/entities/charge-line.entity';
import { OperatorAuditEntity } from '../../contexts/billing/infrastructure/entities/operator-audit.entity';
import { ProviderEventEntity } from '../../contexts/billing/infrastructure/entities/provider-event.entity';
import { SignupRegistrationEntity } from '../../contexts/billing/infrastructure/entities/signup-registration.entity';
import { SubscriptionEntity } from '../../contexts/billing/infrastructure/entities/subscription.entity';
import { TenantPurgeJobEntity } from '../../contexts/billing/infrastructure/entities/tenant-purge-job.entity';
import { FakeBillingProvider } from '../../contexts/billing/infrastructure/providers/fake-billing.provider';
import { uuidv7 } from '../../shared/domain/uuid-v7';
import { addDaysUTC, todayUTC } from '../../shared/utils/calendar-date';
import {
  BillingAccountEntityBuilder,
  ChargeEntityBuilder,
  ChargeLineEntityBuilder,
  OperatorAuditEntityBuilder,
  ProviderEventEntityBuilder,
  SignupRegistrationEntityBuilder,
  SubscriptionEntityBuilder,
  TenantPurgeJobEntityBuilder,
} from '../builders/billing';

export const SEEDED_FREE_TEXT = 'please erase maria@example.com, CPF 123.456.789-09';

export interface SeededBillingTenant {
  tenantId: string;
  jobId: string;
  subscriptionId: string;
  chargeIds: string[];
  googleSub: string;
  taxId: string;
  auditIds: { grace: string; retry: string; deleteTenant: string };
}

export interface SeedBillingTenantOptions {
  tenantId?: string;
  /** Extra charges beyond the two the seed always creates (each with a payment link and a receipt). */
  extraCharges?: number;
  /** A valid CNPJ (check digits are validated when a signup reuses it). */
  taxId?: string;
  /**
   * Seed the tenant as the operator's delete finds it (M27-S24): suspended for this many hours, with
   * NO purge job and no `purge_requested_at`, so the real request creates both. `jobId` is then ''.
   */
  suspendedForHours?: number;
  /** The suspension reason when `suspendedForHours` is set (default `NON_PAYMENT`). */
  suspensionReason?: string;
}

/**
 * A tenant with a row of every billing kind the BILLING purge step touches or keeps: an
 * `IN_PROGRESS` purge job (the work table's foreign key), a subscription, an account with every
 * personal column set, a completed registration, charges that all carry a payment link, an expiry
 * and a receipt link, one line per charge, provider events and four audit rows (a free-text `GRACE`,
 * a `RETRY_PURGE` with `{}` and a `DELETE_TENANT` carrying free text and an extra field).
 */
export async function seedBillingTenant(
  ds: DataSource,
  options: SeedBillingTenantOptions = {},
): Promise<SeededBillingTenant> {
  const tenantId = options.tenantId ?? uuidv7();
  const extraCharges = options.extraCharges ?? 0;
  const taxId = options.taxId ?? '12345678000195';
  const googleSub = `sub-${uuidv7()}`;

  const requested = options.suspendedForHours === undefined;
  const job = new TenantPurgeJobEntityBuilder()
    .withTenantId(tenantId)
    .withStatus('IN_PROGRESS')
    .withReason('OPERATOR_REQUEST')
    .build();
  if (requested) await ds.getRepository(TenantPurgeJobEntity).insert(job);

  const subscriptionBuilder = new SubscriptionEntityBuilder().withTenantId(tenantId);
  const subscription = (
    requested
      ? subscriptionBuilder.withPurgeRequestedAt(new Date())
      : subscriptionBuilder.withSuspension(
          options.suspensionReason ?? 'NON_PAYMENT',
          new Date(Date.now() - options.suspendedForHours! * 3_600_000),
        )
  ).build();
  await ds.getRepository(SubscriptionEntity).insert(subscription);

  await ds
    .getRepository(BillingAccountEntity)
    .insert(
      new BillingAccountEntityBuilder()
        .withTenantId(tenantId)
        .withTaxId('CNPJ', taxId)
        .withLegalName('Maria Silva LTDA')
        .withBillingEmail('maria@example.com')
        .withProvider('ASAAS', `cus_${uuidv7()}`)
        .withTerms('v1', new Date('2026-01-10T12:00:00Z'), 'maria@example.com')
        .build(),
    );
  await ds.query(
    `UPDATE "billing"."billing_accounts" SET "auto_billing_label" = 'Visa 4242' WHERE "tenant_id" = $1`,
    [tenantId],
  );

  const registration = new SignupRegistrationEntityBuilder()
    .withGoogleSub(googleSub)
    .withSource('SELF_SIGNUP')
    .withStatus('COMPLETED')
    .withTaxId('CNPJ', taxId)
    .build();
  await ds.getRepository(SignupRegistrationEntity).insert(registration);
  await ds.query(`UPDATE "billing"."signup_registrations" SET "tenant_id" = $1 WHERE "id" = $2`, [
    tenantId,
    registration.id,
  ]);

  const charges: ChargeEntity[] = [];
  for (let index = 0; index < 2 + extraCharges; index++) {
    charges.push(
      new ChargeEntityBuilder()
        .withTenantId(tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod(addDaysUTC('2026-01-01', index), addDaysUTC('2026-01-31', index))
        .withStatus(index === 0 ? 'PAID' : 'PENDING')
        .withProviderReady('ASAAS', `pay_${uuidv7()}`)
        .withPaymentUrl(
          `https://pay.example.test/${uuidv7()}`,
          new Date('2026-02-01T12:00:00.000Z'),
        )
        .withReceiptUrl(`https://receipt.example.test/${uuidv7()}`)
        .build(),
    );
  }
  await ds.getRepository(ChargeEntity).insert(charges);
  await ds
    .getRepository(ChargeLineEntity)
    .insert(
      charges
        .slice(0, 2)
        .map((charge) =>
          new ChargeLineEntityBuilder().withTenantId(tenantId).withChargeId(charge.id).build(),
        ),
    );

  await ds
    .getRepository(ProviderEventEntity)
    .insert([
      new ProviderEventEntityBuilder().withTenantId(tenantId).withEventId(uuidv7()).build(),
      new ProviderEventEntityBuilder().withTenantId(tenantId).withEventId(uuidv7()).build(),
    ]);

  const audit = (action: string, payload: Record<string, string>) =>
    new OperatorAuditEntityBuilder()
      .withTenantId(tenantId)
      .withAction(action)
      .withPayload(payload)
      .build();
  const grace = audit('GRACE', { reason: SEEDED_FREE_TEXT, graceUntil: '2026-02-01' });
  const retry = audit('RETRY_PURGE', {});
  const deleteTenant = audit('DELETE_TENANT', {
    reason: SEEDED_FREE_TEXT,
    note: 'legacy field',
  });
  await ds.getRepository(OperatorAuditEntity).insert([grace, retry, deleteTenant]);

  return {
    tenantId,
    jobId: requested ? job.id : '',
    subscriptionId: subscription.id,
    chargeIds: charges.map((charge) => charge.id),
    googleSub,
    taxId,
    auditIds: { grace: grace.id, retry: retry.id, deleteTenant: deleteTenant.id },
  };
}

type Row = Record<string, unknown>;

/** What a purge may change or must keep, read back raw (snake-case columns) for exact comparison. */
export interface BillingTenantSnapshot {
  registrations: number;
  account: Row | null;
  /** Fiscal and opaque-id columns of every charge: must be identical before and after. */
  chargeFacts: Row[];
  /** The three scrubbed link columns and the optimistic version of every charge. */
  chargeLinks: Row[];
  chargeLines: Row[];
  subscription: Row | null;
  providerEvents: Row[];
  audit: Row[];
  purgeJobs: number;
}

export async function snapshotBillingTenant(
  ds: DataSource,
  tenantId: string,
): Promise<BillingTenantSnapshot> {
  const rows = (sql: string): Promise<Row[]> => ds.query(sql, [tenantId]);
  const [registrations] = await rows(
    `SELECT count(*)::int AS "n" FROM "billing"."signup_registrations" WHERE "tenant_id" = $1`,
  );
  const [account] = await rows(
    `SELECT "tax_id_type", "tax_id", "legal_name", "billing_email", "address", "auto_billing_label",
            "terms_accepted_by", "provider", "provider_customer_id", "auto_billing",
            "auto_billing_status", "terms_version", "terms_accepted_at"
       FROM "billing"."billing_accounts" WHERE "tenant_id" = $1`,
  );
  const [subscription] = await rows(
    `SELECT * FROM "billing"."subscriptions" WHERE "tenant_id" = $1`,
  );
  const [purgeJobs] = await rows(
    `SELECT count(*)::int AS "n" FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`,
  );
  return {
    registrations: (registrations as { n: number }).n,
    account: account ?? null,
    chargeFacts: await rows(
      `SELECT "id", "subscription_id", "kind", "period_start", "period_end", "due_date",
              "subtotal_minor", "amount_minor", "currency", "status", "method", "paid_at",
              "provider", "provider_charge_id", "refunded_amount_minor"
         FROM "billing"."charges" WHERE "tenant_id" = $1 ORDER BY "id"`,
    ),
    chargeLinks: await rows(
      `SELECT "id", "payment_url", "payment_url_expires_at", "receipt_url", "version"
         FROM "billing"."charges" WHERE "tenant_id" = $1 ORDER BY "id"`,
    ),
    chargeLines: await rows(
      `SELECT * FROM "billing"."charge_lines" WHERE "tenant_id" = $1 ORDER BY "id"`,
    ),
    subscription: subscription ?? null,
    providerEvents: await rows(
      `SELECT * FROM "billing"."provider_events" WHERE "tenant_id" = $1 ORDER BY "event_id"`,
    ),
    audit: await rows(
      `SELECT "id", "actor", "action", "payload", "occurred_at"
         FROM "billing"."operator_audit" WHERE "tenant_id" = $1 ORDER BY "id"`,
    ),
    purgeJobs: (purgeJobs as { n: number }).n,
  };
}

/** Removes the registrations a spec's signup reservations created (they carry no tenant). */
export async function deleteSignupRegistrationsOf(
  ds: DataSource,
  googleSubs: readonly string[],
): Promise<void> {
  if (googleSubs.length === 0) return;
  await ds.query(
    `DELETE FROM "billing"."signup_registrations" WHERE "google_sub" = ANY($1::text[])`,
    [googleSubs],
  );
}

/** Removes everything a spec seeded for these tenants, children first, including the purge work rows. */
export async function deleteBillingTenantRows(
  ds: DataSource,
  tenantIds: readonly string[],
): Promise<void> {
  if (tenantIds.length === 0) return;
  for (const [schema, table] of [
    ['shared', 'tenant_purge_work'],
    ['billing', 'charge_lines'],
    ['billing', 'charges'],
    ['billing', 'provider_events'],
    ['billing', 'operator_audit'],
    ['billing', 'signup_registrations'],
    ['billing', 'billing_accounts'],
    ['billing', 'subscription_items'],
    ['billing', 'subscriptions'],
    ['billing', 'tenant_purge_steps'],
    ['billing', 'tenant_purge_jobs'],
  ] as const) {
    await ds.query(`DELETE FROM "${schema}"."${table}" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
  }
}

/**
 * Makes a seeded charge real at the fake provider: creates the provider's charge and rebinds the
 * row to its id, so a cancel the PROVIDER purge step sends reaches something (the seed's own
 * `pay_...` ids exist nowhere). Returns the provider charge id.
 */
export async function bindChargeToFakeProvider(
  ds: DataSource,
  fake: FakeBillingProvider,
  tenantId: string,
  chargeId: string,
): Promise<string> {
  const { providerCustomerId } = await fake.ensureCustomer(
    tenantId,
    {
      name: 'Lava Rápido',
      email: 'billing@example.test',
      taxId: '11144477735',
      taxIdType: 'CPF',
      accountId: 'account-1',
      countryCode: 'BR',
      address: null,
    },
    null,
  );
  const created = await fake.createCharge({
    merchantProfileKey: 'BRL_FAKE',
    providerCustomerId,
    dueDate: addDaysUTC(todayUTC(), 7),
    lines: [{ description: 'HOTSITE STANDARD', amountMinor: 4900 }],
    currency: 'BRL',
    taxBehavior: 'INCLUSIVE',
    customerLocation: { countryCode: 'BR' },
    description: 'purge seed',
    externalReference: chargeId,
    returnUrl: 'https://app.ikaro.test/dashboard/billing',
  });
  await ds.query(
    `UPDATE "billing"."charges" SET "provider_charge_id" = $1 WHERE "tenant_id" = $2 AND "id" = $3`,
    [created.providerChargeId, tenantId, chargeId],
  );
  return created.providerChargeId;
}
