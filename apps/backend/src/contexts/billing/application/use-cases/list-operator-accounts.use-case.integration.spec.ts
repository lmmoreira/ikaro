import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { ChargeEntityBuilder, SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { createSuspendedExperienceApp } from '../../../../test/utils/suspended-experience-integration-app';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { ChargeEntity } from '../../infrastructure/entities/charge.entity';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { ListOperatorAccountsUseCase } from './list-operator-accounts.use-case';
import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';

const DAY_MS = 24 * 3_600_000;

describe('ListOperatorAccountsUseCase (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: ListOperatorAccountsUseCase;
  const tenantIds: string[] = [];

  const seed = async (opts: { slug: string; name: string; withTenant?: boolean }) => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    if (opts.withTenant !== false) {
      await ds
        .getRepository(TenantEntity)
        .insert(
          new TenantEntityBuilder()
            .withId(tenantId)
            .withSlug(opts.slug)
            .withName(opts.name)
            .build(),
        );
    }
    await ds.getRepository(SubscriptionEntity).insert(
      new SubscriptionEntityBuilder()
        .withTenantId(tenantId)
        .withStatus('PAST_DUE')
        .withPastDueSince(new Date(Date.now() - 3 * DAY_MS))
        .build(),
    );
    return tenantId;
  };

  const pageContaining = async (ids: string[]) => {
    const { items } = await useCase.execute({ limit: 100, offset: 0 });
    return items.filter((item) => ids.includes(item.tenantId));
  };

  beforeAll(async () => {
    ({ app, ds } = await createSuspendedExperienceApp());
    useCase = app.get(ListOperatorAccountsUseCase);
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM "billing"."charges" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(
      `DELETE FROM "billing"."subscription_items" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenantIds],
    );
    await ds.query(`DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, [tenantIds]);
    await app.close();
  });

  it('adds each tenant name and slug to the page, from the one batched Platform read', async () => {
    const a = await seed({ slug: `acc-a-${uuidv7().slice(-10)}`, name: 'Lava Alfa' });
    const b = await seed({ slug: `acc-b-${uuidv7().slice(-10)}`, name: 'Lava Beta' });

    const items = await pageContaining([a, b]);

    expect(items.map((i) => i.name).sort()).toEqual(['Lava Alfa', 'Lava Beta']);
    expect(items.every((i) => typeof i.slug === 'string' && i.slug.startsWith('acc-'))).toBe(true);
    expect(items[0]).toMatchObject({ status: 'PAST_DUE' });
  });

  it('keeps the billing facts of UC-111 on each item (overdue days, the last charge)', async () => {
    const tenantId = await seed({ slug: `acc-c-${uuidv7().slice(-10)}`, name: 'Lava Gama' });
    const subscription = await ds.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId });
    await ds
      .getRepository(ChargeEntity)
      .insert(
        new ChargeEntityBuilder()
          .withTenantId(tenantId)
          .withSubscriptionId(subscription.id)
          .withStatus('OVERDUE')
          .withDueDate(addDaysUTC(todayUTC(), -5))
          .build(),
      );

    const [item] = await pageContaining([tenantId]);

    expect(item?.overdueDays).toBeGreaterThanOrEqual(4);
    expect(item?.lastCharge).toMatchObject({ status: 'OVERDUE' });
  });

  it('does not fail the page for a subscription whose tenant row is gone: name and slug are null', async () => {
    const orphan = await seed({ slug: 'unused', name: 'unused', withTenant: false });

    const [item] = await pageContaining([orphan]);

    expect(item).toMatchObject({ tenantId: orphan, name: null, slug: null });
  });

  it('reads only the page: a tenant outside it is neither listed nor looked up', async () => {
    await seed({ slug: `acc-d-${uuidv7().slice(-10)}`, name: 'Lava Delta' });

    const { items, pagination } = await useCase.execute({ limit: 1, offset: 0 });

    expect(items).toHaveLength(1);
    expect(pagination.total).toBeGreaterThan(1);
    expect(pagination.hasMore).toBe(true);
  });

  it('reads one account by its tenant id, whatever page it would sit on in the list', async () => {
    const wanted = await seed({ slug: `acc-e-${uuidv7().slice(-10)}`, name: 'Lava Echo' });

    const { items, pagination } = await useCase.execute({ tenantId: wanted, limit: 1, offset: 0 });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ tenantId: wanted, name: 'Lava Echo' });
    expect(pagination).toMatchObject({ total: 1, hasMore: false });
  });
});
