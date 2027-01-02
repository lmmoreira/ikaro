// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  SignupRegistrationEntityBuilder,
  SubscriptionEntityBuilder,
} from '../../../../test/builders/billing';
import {
  TenantEntityBuilder,
  TenantProvisionedEventBuilder,
} from '../../../../test/builders/platform';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { CreateTrialSubscriptionUseCase } from '../../application/use-cases/create-trial-subscription.use-case';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { SignupRegistrationEntity } from '../entities/signup-registration.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';

// M27-S21: Billing's own TenantProvisioned consumer declares skipWhenPurging. The real
// GatedEventBus, the real Billing access adapter (a purge-marked subscription row), the real
// handler, the real use case and the real database run together; every assertion is a database
// outcome. A purge-marked tenant keeps its registration reserved because the handler never runs.
describe('TenantProvisionedBillingHandler behind the real gate (integration, M27-S21)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let bus: Awaited<ReturnType<typeof createBillingIntegrationApp>>['eventBus'];
  let execute: jest.SpyInstance;
  const tenantIds: string[] = [];
  const registrationIds: string[] = [];

  const newRegistration = async (): Promise<string> => {
    const entity = new SignupRegistrationEntityBuilder().asOperator().build();
    registrationIds.push(entity.id);
    await ds.getRepository(SignupRegistrationEntity).insert(entity);
    return entity.id;
  };

  const seedSubscription = async (
    build: (b: SubscriptionEntityBuilder) => SubscriptionEntityBuilder,
  ): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await ds
      .getRepository(SubscriptionEntity)
      .insert(build(new SubscriptionEntityBuilder().withTenantId(tenantId)).build());
    return tenantId;
  };

  // A brand-new tenant has a Platform row and no subscription yet, which the access read answers as
  // the provisioning window (a pending trial), exactly as in production when the event arrives.
  const newTenantWithPlatformRow = async (): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await ds
      .getRepository(TenantEntity)
      .save(new TenantEntityBuilder().withId(tenantId).withSlug(`gate-${tenantId}`).build());
    return tenantId;
  };

  const provision = (tenantId: string, registrationId: string) =>
    bus.publish(
      new TenantProvisionedEventBuilder()
        .withTenantId(tenantId)
        .withSlug(`gate-${uuidv7()}`)
        .withAdminEmail('dono@lavacar.com.br')
        .withRegistrationId(registrationId)
        .build(),
    );

  const registrationStatus = async (id: string): Promise<string> =>
    (await ds.getRepository(SignupRegistrationEntity).findOneByOrFail({ id })).status;

  beforeAll(async () => {
    ({ app, ds, eventBus: bus } = await createBillingIntegrationApp({ gatedEventBus: true }));
    // Calls through to the real use case: the spy only counts how often the gate lets it run.
    execute = jest.spyOn(app.get(CreateTrialSubscriptionUseCase), 'execute');
  });

  beforeEach(() => execute.mockClear());

  afterEach(async () => {
    await ds.query(`DELETE FROM billing.billing_accounts WHERE tenant_id = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(`DELETE FROM billing.subscription_items WHERE tenant_id = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(`DELETE FROM billing.subscriptions WHERE tenant_id = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(`DELETE FROM billing.signup_registrations WHERE id = ANY($1::uuid[])`, [
      registrationIds,
    ]);
    await ds.getRepository(TenantEntity).delete(tenantIds);
    tenantIds.length = 0;
    registrationIds.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates the trial for a genuinely new tenant (no subscription yet), through the gate', async () => {
    const tenantId = await newTenantWithPlatformRow();
    const registrationId = await newRegistration();

    await provision(tenantId, registrationId);

    await expect(ds.getRepository(SubscriptionEntity).count({ where: { tenantId } })).resolves.toBe(
      1,
    );
    await expect(registrationStatus(registrationId)).resolves.toBe('COMPLETED');
  });

  it('does nothing for a tenant with a purge requested: its registration stays reserved', async () => {
    const tenantId = await seedSubscription((b) =>
      b.withStatus('ACTIVE').withPurgeRequestedAt(new Date()),
    );
    const registrationId = await newRegistration();

    await provision(tenantId, registrationId);

    expect(execute).not.toHaveBeenCalled();
    await expect(registrationStatus(registrationId)).resolves.toBe('RESERVED');
  });

  it("still completes another tenant's registration while one tenant is purging (tenant isolation)", async () => {
    await seedSubscription((b) => b.withStatus('ACTIVE').withPurgeRequestedAt(new Date()));
    const otherTenant = await newTenantWithPlatformRow();
    const registrationId = await newRegistration();

    await provision(otherTenant, registrationId);

    await expect(registrationStatus(registrationId)).resolves.toBe('COMPLETED');
  });

  it('still runs the handler for a tenant that is only suspended', async () => {
    const tenantId = await seedSubscription((b) => b.withSuspension('NON_PAYMENT', new Date()));
    const registrationId = await newRegistration();

    await provision(tenantId, registrationId);

    expect(execute).toHaveBeenCalledTimes(1);
  });
});
