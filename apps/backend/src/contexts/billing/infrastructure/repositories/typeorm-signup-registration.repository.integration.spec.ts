// @tier standard

import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TaxId } from '../../../../shared/value-objects/tax-id.vo';
import {
  BillingAccountEntityBuilder,
  SignupRegistrationBuilder,
  SignupRegistrationEntityBuilder,
  SubscriptionEntityBuilder,
} from '../../../../test/builders/billing';
import { createTestDataSource } from '../../../../test/test-datasource';
import { explainPlan } from '../../../../test/utils/explain-plan';
import { SignupRegistrationNotAvailableError } from '../../domain/errors/billing-domain.error';
import { BillingAccountEntity } from '../entities/billing-account.entity';
import { SignupRegistrationEntity } from '../entities/signup-registration.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { TypeOrmSignupRegistrationRepository } from './typeorm-signup-registration.repository';
import { signupRegistrationToDomain } from './typeorm-signup-registration.mapper';

// A fresh 11-digit tax id per test, so a run overlapping this one can never hold the same value.
const newTaxId = (): string => uuidv7().replace(/\D/g, '').padEnd(11, '0').slice(0, 11);

describe('TypeOrmSignupRegistrationRepository (integration)', () => {
  let dataSource: DataSource;
  let repo: TypeOrmSignupRegistrationRepository;
  // A fresh tenant and Google sub per scenario; every row is deleted after each test.
  const tenants: string[] = [];
  const subs: string[] = [];
  const registrationIds: string[] = [];
  let cpf = newTaxId();

  const newTenant = (): string => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    return tenantId;
  };

  const newSub = (): string => {
    const sub = `sub-${uuidv7()}`;
    subs.push(sub);
    return sub;
  };

  const seedRegistration = async (entity: SignupRegistrationEntity): Promise<void> => {
    registrationIds.push(entity.id);
    await dataSource.getRepository(SignupRegistrationEntity).insert(entity);
  };

  const seedSubscription = (tenantId: string, hasEverPaid: boolean): Promise<unknown> =>
    dataSource
      .getRepository(SubscriptionEntity)
      .insert(
        new SubscriptionEntityBuilder().withTenantId(tenantId).withHasEverPaid(hasEverPaid).build(),
      );

  const seedAccount = (tenantId: string, taxId: string): Promise<unknown> =>
    dataSource
      .getRepository(BillingAccountEntity)
      .insert(
        new BillingAccountEntityBuilder().withTenantId(tenantId).withTaxId('CPF', taxId).build(),
      );

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    repo = new TypeOrmSignupRegistrationRepository(
      dataSource.getRepository(SignupRegistrationEntity),
    );
  });

  beforeEach(() => {
    cpf = newTaxId();
  });

  afterEach(async () => {
    await dataSource.query(
      `DELETE FROM "billing"."signup_registrations" WHERE "id" = ANY($1::uuid[]) OR "google_sub" = ANY($2::text[]) OR "tenant_id" = ANY($3::uuid[]) OR "tax_id" = $4`,
      [registrationIds, subs, tenants, cpf],
    );
    await dataSource.query(
      `DELETE FROM "billing"."billing_accounts" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenants],
    );
    await dataSource.query(
      `DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenants],
    );
    tenants.length = 0;
    subs.length = 0;
    registrationIds.length = 0;
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  describe('save', () => {
    it('round-trips a SELF_SIGNUP registration with its tax id and terms', async () => {
      const googleSub = newSub();
      const registration = new SignupRegistrationBuilder()
        .withGoogleSub(googleSub)
        .withTaxId(TaxId.reconstitute(cpf, 'CPF'))
        .build();
      registrationIds.push(registration.id);

      await repo.save(registration);

      const row = await dataSource
        .getRepository(SignupRegistrationEntity)
        .findOneByOrFail({ id: registration.id });
      expect(row).toMatchObject({
        status: 'RESERVED',
        source: 'SELF_SIGNUP',
        tenantId: null,
        googleSub,
        taxIdType: 'CPF',
        taxId: cpf,
        termsVersion: registration.terms?.version,
      });
    });

    it('round-trips the exempt flag of an OPERATOR registration', async () => {
      const registration = new SignupRegistrationBuilder().asOperator().withExempt().build();
      registrationIds.push(registration.id);

      await repo.save(registration);

      const row = await dataSource
        .getRepository(SignupRegistrationEntity)
        .findOneByOrFail({ id: registration.id });
      expect(row.exempt).toBe(true);
      expect(signupRegistrationToDomain(row).exempt).toBe(true);
    });

    it('stores an OPERATOR registration with no Google sub and no terms', async () => {
      const registration = new SignupRegistrationBuilder().asOperator().build();
      registrationIds.push(registration.id);

      await repo.save(registration);

      const row = await dataSource
        .getRepository(SignupRegistrationEntity)
        .findOneByOrFail({ id: registration.id });
      expect(row).toMatchObject({
        source: 'OPERATOR',
        googleSub: null,
        termsVersion: null,
        termsAcceptedAt: null,
      });
    });
  });

  describe('findGoogleSubHistory', () => {
    it('is empty for a Google account with no registration', async () => {
      await expect(repo.findGoogleSubHistory(newSub())).resolves.toEqual([]);
    });

    it('reads paid, unpaid, subscription-less and in-flight rows of that sub', async () => {
      const googleSub = newSub();
      const paidTenant = newTenant();
      const unpaidTenant = newTenant();
      const noSubscriptionTenant = newTenant();
      await seedSubscription(paidTenant, true);
      await seedSubscription(unpaidTenant, false);
      for (const entity of [
        new SignupRegistrationEntityBuilder().withGoogleSub(googleSub).completedFor(paidTenant),
        new SignupRegistrationEntityBuilder().withGoogleSub(googleSub).completedFor(unpaidTenant),
        new SignupRegistrationEntityBuilder()
          .withGoogleSub(googleSub)
          .completedFor(noSubscriptionTenant),
        new SignupRegistrationEntityBuilder().withGoogleSub(googleSub),
      ]) {
        await seedRegistration(entity.build());
      }

      const history = await repo.findGoogleSubHistory(googleSub);

      expect(history).toHaveLength(4);
      expect(
        history.filter((entry) => entry.status === 'COMPLETED' && entry.hasEverPaid),
      ).toHaveLength(1);
      expect(
        history.filter((entry) => entry.status === 'COMPLETED' && !entry.hasEverPaid),
      ).toHaveLength(2);
      expect(history.filter((entry) => entry.status === 'RESERVED')).toEqual([
        { status: 'RESERVED', hasEverPaid: false, tenantId: null, createdAt: expect.any(Date) },
      ]);
    });

    // M26-S24: the eligibility read names the earliest unpaid tenant, so each COMPLETED entry
    // carries its tenant id and when it was reserved.
    it('carries the tenant id and the reservation time of each COMPLETED row', async () => {
      const googleSub = newSub();
      const tenantId = newTenant();
      const reservedAt = new Date('2026-10-01T10:00:00Z');
      await seedSubscription(tenantId, false);
      await seedRegistration(
        new SignupRegistrationEntityBuilder()
          .withGoogleSub(googleSub)
          .completedFor(tenantId)
          .withCreatedAt(reservedAt)
          .build(),
      );

      await expect(repo.findGoogleSubHistory(googleSub)).resolves.toEqual([
        { status: 'COMPLETED', hasEverPaid: false, tenantId, createdAt: reservedAt },
      ]);
    });

    it('ignores OPERATOR rows and other Google accounts', async () => {
      const googleSub = newSub();
      await seedRegistration(new SignupRegistrationEntityBuilder().withGoogleSub(newSub()).build());
      await seedRegistration(new SignupRegistrationEntityBuilder().asOperator().build());

      await expect(repo.findGoogleSubHistory(googleSub)).resolves.toEqual([]);
    });

    // Tenant-less by design: a read returns only the status, the paid flag, the tenant id and the
    // reservation time of the asked sub's rows, never a Google sub or a tax id.
    it('exposes neither the Google sub nor the tax id', async () => {
      const googleSub = newSub();
      await seedRegistration(
        new SignupRegistrationEntityBuilder()
          .withGoogleSub(googleSub)
          .withTaxId('CPF', cpf)
          .build(),
      );

      const [entry] = await repo.findGoogleSubHistory(googleSub);

      expect(Object.keys(entry).sort()).toEqual(['createdAt', 'hasEverPaid', 'status', 'tenantId']);
    });
  });

  describe('isTaxIdHeldByUnpaid', () => {
    it('is false for a tax id nobody holds', async () => {
      await expect(repo.isTaxIdHeldByUnpaid(cpf)).resolves.toBe(false);
    });

    it('is true when a billing account whose subscription never paid holds it', async () => {
      const tenantId = newTenant();
      await seedSubscription(tenantId, false);
      await seedAccount(tenantId, cpf);

      await expect(repo.isTaxIdHeldByUnpaid(cpf)).resolves.toBe(true);
    });

    it('is false when the holding account paid', async () => {
      const tenantId = newTenant();
      await seedSubscription(tenantId, true);
      await seedAccount(tenantId, cpf);

      await expect(repo.isTaxIdHeldByUnpaid(cpf)).resolves.toBe(false);
    });

    it('is true while an in-flight RESERVED registration holds it, false once COMPLETED', async () => {
      const registration = new SignupRegistrationEntityBuilder().withTaxId('CPF', cpf).build();
      await seedRegistration(registration);
      await expect(repo.isTaxIdHeldByUnpaid(cpf)).resolves.toBe(true);

      await dataSource
        .getRepository(SignupRegistrationEntity)
        .update(
          { id: registration.id },
          { status: 'COMPLETED', taxId: null, taxIdType: null, tenantId: newTenant() },
        );

      await expect(repo.isTaxIdHeldByUnpaid(cpf)).resolves.toBe(false);
    });

    it('reads IDX_billing_billing_accounts_tax_id for the account half', async () => {
      // Plain index scans off too: on the statistics of a near-empty table the planner can walk
      // the tenant unique index and filter on `tax_id`; only a bitmap scan needs an index
      // condition, so the partial `tax_id` index is the one that can serve the predicate. Nested
      // loops are off as well, so the join cannot start from the subscriptions and probe the
      // accounts through that tenant unique constraint, which no `onlyIndex` can drop.
      const plan = await explainPlan(
        dataSource,
        `SELECT 1
           FROM billing.billing_accounts a
           JOIN billing.subscriptions s ON s.tenant_id = a.tenant_id
          WHERE a.tax_id = $1 AND s.has_ever_paid = false`,
        [cpf],
        {
          planner: { indexscan: 'off', nestloop: 'off' },
          onlyIndex: {
            table: 'billing.billing_accounts',
            keep: 'IDX_billing_billing_accounts_tax_id',
          },
        },
      );

      expect(plan).toUseIndex('IDX_billing_billing_accounts_tax_id');
    });
  });

  describe('findById', () => {
    it('round-trips a stored registration and returns null for an unknown id', async () => {
      const registration = new SignupRegistrationBuilder()
        .withGoogleSub(newSub())
        .withTaxId(TaxId.reconstitute(cpf, 'CPF'))
        .build();
      registrationIds.push(registration.id);
      await repo.save(registration);

      await expect(repo.findById(registration.id)).resolves.toEqual(registration);
      await expect(repo.findById(uuidv7())).resolves.toBeNull();
    });
  });

  describe('complete', () => {
    it('sets the tenant, marks the row COMPLETED and clears the tax id, keeping the Google sub and terms', async () => {
      const googleSub = newSub();
      const registration = new SignupRegistrationBuilder()
        .withGoogleSub(googleSub)
        .withTaxId(TaxId.reconstitute(cpf, 'CPF'))
        .build();
      registrationIds.push(registration.id);
      await repo.save(registration);
      const tenantId = newTenant();

      await repo.complete(registration.complete(tenantId));

      const row = await dataSource
        .getRepository(SignupRegistrationEntity)
        .findOneByOrFail({ id: registration.id });
      expect(row).toMatchObject({
        status: 'COMPLETED',
        tenantId,
        taxId: null,
        taxIdType: null,
        googleSub,
        termsVersion: registration.terms?.version,
      });
    });

    it('matches nothing for a registration that is already COMPLETED: the first tenant keeps it', async () => {
      const registration = new SignupRegistrationBuilder().asOperator().build();
      registrationIds.push(registration.id);
      await repo.save(registration);
      const firstTenant = newTenant();
      await repo.complete(registration.complete(firstTenant));

      await expect(repo.complete(registration.complete(newTenant()))).rejects.toThrow(
        SignupRegistrationNotAvailableError,
      );

      const row = await dataSource
        .getRepository(SignupRegistrationEntity)
        .findOneByOrFail({ id: registration.id });
      expect(row.tenantId).toBe(firstTenant);
    });

    it('refuses an id that was never stored', async () => {
      const registration = new SignupRegistrationBuilder().asOperator().build();

      await expect(repo.complete(registration.complete(newTenant()))).rejects.toThrow(
        SignupRegistrationNotAvailableError,
      );
    });
  });
});
