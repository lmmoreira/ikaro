import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { TenantProvisionedEventBuilder } from '../../../../test/builders/platform';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { CreateTrialSubscriptionUseCase } from '../../application/use-cases/create-trial-subscription.use-case';
import { SubscriptionEntity } from '../entities/subscription.entity';

// M27-S21: Billing's own TenantProvisioned consumer declares skipWhenPurging. Run through the real
// GatedEventBus and the real Billing access adapter (a purge-marked subscription row), so the
// declaration, the gate and the access answer are exercised together. The use case is spied
// because a tenant with a subscription row would not get a second trial either way.
describe('TenantProvisionedBillingHandler behind the real gate (integration, M27-S21)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let bus: Awaited<ReturnType<typeof createBillingIntegrationApp>>['eventBus'];
  let execute: jest.SpyInstance;
  const tenantIds: string[] = [];

  const seed = async (build: (b: SubscriptionEntityBuilder) => SubscriptionEntityBuilder) => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await ds
      .getRepository(SubscriptionEntity)
      .insert(build(new SubscriptionEntityBuilder().withTenantId(tenantId)).build());
    return tenantId;
  };

  beforeAll(async () => {
    ({ app, ds, eventBus: bus } = await createBillingIntegrationApp({ gatedEventBus: true }));
    execute = jest
      .spyOn(app.get(CreateTrialSubscriptionUseCase), 'execute')
      .mockResolvedValue(undefined as never);
  });

  beforeEach(() => execute.mockClear());

  afterAll(async () => {
    await ds.query(`DELETE FROM billing.subscriptions WHERE tenant_id = ANY($1)`, [tenantIds]);
    await app.close();
  });

  it('does not create a trial for a tenant with a purge requested', async () => {
    const tenantId = await seed((b) => b.withStatus('ACTIVE').withPurgeRequestedAt(new Date()));

    await bus.publish(new TenantProvisionedEventBuilder().withTenantId(tenantId).build());

    expect(execute).not.toHaveBeenCalled();
  });

  it('still runs for a tenant that is only suspended', async () => {
    const tenantId = await seed((b) => b.withSuspension('NON_PAYMENT', new Date()));

    await bus.publish(new TenantProvisionedEventBuilder().withTenantId(tenantId).build());

    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("runs for an operational tenant while another tenant's purge is requested (tenant isolation)", async () => {
    await seed((b) => b.withStatus('ACTIVE').withPurgeRequestedAt(new Date()));
    const other = await seed((b) => b.withStatus('ACTIVE'));

    await bus.publish(new TenantProvisionedEventBuilder().withTenantId(other).build());

    expect(execute).toHaveBeenCalledTimes(1);
  });
});
