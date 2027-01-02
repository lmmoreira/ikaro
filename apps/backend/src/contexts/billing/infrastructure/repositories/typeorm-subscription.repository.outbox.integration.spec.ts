// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { TypeOrmSubscriptionRepository } from './typeorm-subscription.repository';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';

// The subscription write and the events the aggregate raised leave one outcome together: both
// durable on commit, neither on rollback. This runs the REAL outbox publisher (the billing
// integration app replaces it with an in-process bus), so it reads `shared.outbox` itself.
describe('TypeOrmSubscriptionRepository → outbox (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let txManager: ITransactionManager;
  let repo: TypeOrmSubscriptionRepository;
  const tenants: string[] = [];

  const newTenant = (): string => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    return tenantId;
  };

  const seed = async (tenantId: string): Promise<void> => {
    await dataSource
      .getRepository(SubscriptionEntity)
      .insert(new SubscriptionEntityBuilder().withTenantId(tenantId).withStatus('ACTIVE').build());
  };

  beforeAll(async () => {
    ({ app, ds: dataSource } = await createBillingIntegrationApp({
      useRealOutbox: true,
      outboxConfig: { OUTBOX_INLINE_DISPATCH_ENABLED: false },
    }));
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    const publisher = app.get<IOutboxPublisher>(OUTBOX_PUBLISHER);
    repo = new TypeOrmSubscriptionRepository(
      dataSource.getRepository(SubscriptionEntity),
      publisher,
    );
  });

  afterEach(async () => {
    if (tenants.length > 0) {
      await deleteOutboxRows(dataSource, tenants);
      await dataSource.query(
        `DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`,
        [tenants],
      );
      tenants.length = 0;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('commits the subscription change and exactly one SubscriptionSuspended outbox row together', async () => {
    const tenantId = newTenant();
    await seed(tenantId);

    await txManager.run(async () => {
      const subscription = await repo.findByTenantIdForUpdate(tenantId);
      subscription?.suspendByOperator(new Date(), 'corr-outbox', null);
      if (subscription) await repo.save(subscription);
    });

    const row = await dataSource.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId });
    expect(row).toMatchObject({ status: 'SUSPENDED', suspensionReason: 'OPERATOR' });
    const events = await findOutboxRows(dataSource, { tenantIds: [tenantId] });
    expect(events.map((event) => event.eventName)).toEqual(['SubscriptionSuspended']);
    expect(events[0]?.payload).toMatchObject({ correlationId: 'corr-outbox' });
  });

  it('leaves neither the subscription change nor an outbox row when the transaction rolls back', async () => {
    const tenantId = newTenant();
    await seed(tenantId);

    await expect(
      txManager.run(async () => {
        const subscription = await repo.findByTenantIdForUpdate(tenantId);
        subscription?.suspendByOperator(new Date(), 'corr-rollback', null);
        if (subscription) await repo.save(subscription);
        throw new Error('a later step failed');
      }),
    ).rejects.toThrow('a later step failed');

    const row = await dataSource.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId });
    expect(row).toMatchObject({ status: 'ACTIVE', suspensionReason: null, version: 0 });
    expect(await findOutboxRows(dataSource, { tenantIds: [tenantId] })).toHaveLength(0);
  });
});
