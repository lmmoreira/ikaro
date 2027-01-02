// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ChargeEntityBuilder,
  SubscriptionEntityBuilder,
  TenantPurgeJobEntityBuilder,
  TenantPurgeStepEntityBuilder,
} from '../../../../test/builders/billing';
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { createSuspendedExperienceApp } from '../../../../test/utils/suspended-experience-integration-app';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { ChargeEntity } from '../../infrastructure/entities/charge.entity';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { TenantPurgeJobEntity } from '../../infrastructure/entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from '../../infrastructure/entities/tenant-purge-step.entity';
import { ListTenantBillingStatusUseCase } from './list-tenant-billing-status.use-case';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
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
    await ds.query(
      `DELETE FROM "billing"."tenant_purge_steps" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenantIds],
    );
    await ds.query(
      `DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenantIds],
    );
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
  describe('the purge job and the completed-purge exclusion (M27-S18)', () => {
    const T = new Date('2026-12-01T10:00:00.000Z');

    const seedJob = async (
      tenantId: string,
      status: string,
      opts: { id?: string; requestedAt?: Date; lastError?: string | null } = {},
    ) => {
      const entity = new TenantPurgeJobEntityBuilder()
        .withTenantId(tenantId)
        .withStatus(status)
        .withRequestedAt(opts.requestedAt ?? T)
        .withCompletedAt(status === 'COMPLETED' ? (opts.requestedAt ?? T) : null)
        .withLastError(opts.lastError ?? null);
      if (opts.id) entity.withId(opts.id);
      const job = entity.build();
      await ds.getRepository(TenantPurgeJobEntity).insert(job);
      await ds
        .getRepository(SubscriptionEntity)
        .update({ tenantId }, { purgeRequestedAt: opts.requestedAt ?? T });
      return job;
    };

    it('leaves a completed tenant out of the page, the total and the pagination, and keeps one whose newest job is in flight', async () => {
      const done = await seed({ slug: 'unused', name: 'unused', withTenant: false });
      const reopened = await seed({ slug: `acc-r-${uuidv7().slice(-10)}`, name: 'Lava Reaberta' });
      const plain = await seed({ slug: `acc-p-${uuidv7().slice(-10)}`, name: 'Lava Simples' });
      await seedJob(done, 'COMPLETED');
      await seedJob(reopened, 'COMPLETED', { requestedAt: new Date(T.getTime() - 86_400_000) });
      await seedJob(reopened, 'IN_PROGRESS');
      const before = await useCase.execute({ limit: 100, offset: 0 });

      const ids = before.items.map((item) => item.tenantId);

      expect(ids).not.toContain(done);
      expect(ids).toEqual(expect.arrayContaining([reopened, plain]));
      expect(before.pagination.total).toBe(before.items.length);
      const keysetPage = await useCase.execute({ limit: 1, offset: before.items.length - 1 });
      expect(keysetPage.pagination.hasMore).toBe(false);
    });

    it('an exact lookup of a completed tenant answers the retained subscription with null identity and the COMPLETED job, kept provider warning included', async () => {
      const done = await seed({ slug: 'unused', name: 'unused', withTenant: false });
      const job = await seedJob(done, 'COMPLETED');
      await ds.getRepository(TenantPurgeStepEntity).insert(
        new TenantPurgeStepEntityBuilder()
          .withTenantId(done)
          .withJobId(job.id)
          .withParticipant('PROVIDER')
          .withCompletedAt(T)
          .withMetadata({ counts: {}, metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED' } })
          .build() as QueryDeepPartialEntity<TenantPurgeStepEntity>,
      );

      const { items, pagination } = await useCase.execute({ tenantId: done, limit: 1, offset: 0 });

      expect(pagination.total).toBe(1);
      expect(items[0]).toMatchObject({
        tenantId: done,
        name: null,
        slug: null,
        canDelete: false,
        purgeJob: {
          id: job.id,
          status: 'COMPLETED',
          providerIncomplete: true,
          completedParticipants: 1,
        },
      });
    });

    it('an unknown tenant id answers nothing, so a missing row never reads as completion', async () => {
      const { items } = await useCase.execute({ tenantId: uuidv7(), limit: 1, offset: 0 });
      expect(items).toEqual([]);
    });

    it("reports a failed job's participant, code and constraint, and never another tenant's job", async () => {
      const failed = await seed({ slug: `acc-f-${uuidv7().slice(-10)}`, name: 'Lava Falha' });
      const other = await seed({ slug: `acc-o-${uuidv7().slice(-10)}`, name: 'Lava Outra' });
      await seedJob(failed, 'FAILED', {
        lastError: '[LOYALTY] FK_VIOLATION fk_loyalty_entry_customer',
      });

      const items = await pageContaining([failed, other]);
      const byTenant = new Map(items.map((item) => [item.tenantId, item]));

      expect(byTenant.get(failed)?.purgeJob).toMatchObject({
        status: 'FAILED',
        failedParticipant: 'LOYALTY',
        failureCode: 'FK_VIOLATION',
        failureConstraint: 'fk_loyalty_entry_customer',
      });
      expect(byTenant.get(other)?.purgeJob).toBeNull();
    });

    it('reads a full page in a bounded number of statements (no query per row)', async () => {
      for (let i = 0; i < 12; i += 1) {
        const tenantId = await seed({ slug: `acc-q${i}-${uuidv7().slice(-9)}`, name: `Lava ${i}` });
        await seedJob(tenantId, 'IN_PROGRESS', { requestedAt: new Date(T.getTime() + i) });
      }
      let statements = 0;
      const original = ds.logger;
      ds.logger = {
        logQuery: () => {
          statements += 1;
        },
        logQueryError: () => undefined,
        logQuerySlow: () => undefined,
        logSchemaBuild: () => undefined,
        logMigration: () => undefined,
        log: () => undefined,
      };
      try {
        const { items } = await useCase.execute({ limit: 100, offset: 0 });
        expect(items.length).toBeGreaterThanOrEqual(12);
      } finally {
        ds.logger = original;
      }

      // list + count, charges, tenant identities, latest jobs, their steps, the work rows: a constant.
      expect(statements).toBeGreaterThan(0);
      expect(statements).toBeLessThanOrEqual(10);
    });

    it('the key-guarded internal list is unchanged: it still lists a tenant whose purge completed', async () => {
      const done = await seed({ slug: 'unused', name: 'unused', withTenant: false });
      await seedJob(done, 'COMPLETED');
      const internal = app.get(ListTenantBillingStatusUseCase);

      const { items } = await internal.execute({ limit: 100, offset: 0 });
      const row = items.find((item) => item.tenantId === done);

      expect(row).toBeDefined();
      expect(Object.keys(row ?? {})).not.toContain('purgeJob');
    });
  });
});
