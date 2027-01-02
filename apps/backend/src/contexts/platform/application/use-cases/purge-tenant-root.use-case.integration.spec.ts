// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import {
  ChatbotMessageBuilder,
  ChatbotProviderBalanceBuilder,
  ChatbotSessionBuilder,
  HotsiteConfigBuilder,
  LeadFormConfigBuilder,
  LeadFormSubmissionBuilder,
  TenantBuilder,
} from '../../../../test/builders/platform';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryFrontendRevalidationPort } from '../../../../test/infrastructure/in-memory-frontend-revalidation.port';
import { createPlatformIntegrationApp } from '../../../../test/utils/platform-integration-app';
import { CHATBOT_MESSAGE_REPOSITORY } from '../ports/chatbot-message-repository.port';
import type { IChatbotMessageRepository } from '../ports/chatbot-message-repository.port';
import {
  CHATBOT_PROVIDER_BALANCE_REPOSITORY,
  IChatbotProviderBalanceRepository,
} from '../ports/chatbot-provider-balance-repository.port';
import { CHATBOT_SESSION_REPOSITORY } from '../ports/chatbot-session-repository.port';
import type { IChatbotSessionRepository } from '../ports/chatbot-session-repository.port';
import { FRONTEND_REVALIDATION_PORT } from '../ports/frontend-revalidation.port';
import { HOTSITE_CONFIG_REPOSITORY } from '../ports/hotsite-config-repository.port';
import type { IHotsiteConfigRepository } from '../ports/hotsite-config-repository.port';
import { LEAD_FORM_CONFIG_REPOSITORY } from '../ports/lead-form-config-repository.port';
import type { ILeadFormConfigRepository } from '../ports/lead-form-config-repository.port';
import { LEAD_FORM_SUBMISSION_REPOSITORY } from '../ports/lead-form-submission-repository.port';
import type { ILeadFormSubmissionRepository } from '../ports/lead-form-submission-repository.port';
import { TENANT_REPOSITORY } from '../ports/tenant-repository.port';
import type { ITenantRepository } from '../ports/tenant-repository.port';
import { PlatformModule } from '../../platform.module';
import { PurgeTenantRootUseCase } from './purge-tenant-root.use-case';

const PLATFORM_TABLES = [
  'chatbot_messages',
  'chatbot_sessions',
  'lead_form_submission_question_refs',
  'lead_form_answers',
  'lead_form_submissions',
  'lead_form_configs',
  'hotsite_configs',
  'tenants',
] as const;
const BALANCE_PROVIDER = 'purge-root-spec-provider';

describe('PurgeTenantRootUseCase (integration — real Postgres and purge kit)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: InMemoryEventBus;
  let frontend: InMemoryFrontendRevalidationPort;
  let useCase: PurgeTenantRootUseCase;
  let tenants: ITenantRepository;
  let sessions: IChatbotSessionRepository;
  let messages: IChatbotMessageRepository;
  let submissions: ILeadFormSubmissionRepository;
  let leadFormConfigs: ILeadFormConfigRepository;
  let hotsiteConfigs: IHotsiteConfigRepository;
  let balances: IChatbotProviderBalanceRepository;
  const seededTenantIds: string[] = [];

  beforeAll(async () => {
    frontend = new InMemoryFrontendRevalidationPort();
    const created = await createPlatformIntegrationApp({
      withPurgeKit: true,
      overrideProviders: [{ provide: FRONTEND_REVALIDATION_PORT, useValue: frontend }],
    });
    app = created.app;
    ds = created.ds;
    eventBus = created.eventBus;
    // The instances PlatformModule exports are the ones the use case injects (PlatformSettingsModule
    // provides its own copies of some tokens, so a non-strict lookup could return those).
    const get = <T>(token: symbol): T => app.select(PlatformModule).get<T>(token, { strict: true });
    useCase = app.get(PurgeTenantRootUseCase);
    tenants = get(TENANT_REPOSITORY);
    sessions = get(CHATBOT_SESSION_REPOSITORY);
    messages = get(CHATBOT_MESSAGE_REPOSITORY);
    submissions = get(LEAD_FORM_SUBMISSION_REPOSITORY);
    leadFormConfigs = get(LEAD_FORM_CONFIG_REPOSITORY);
    hotsiteConfigs = get(HOTSITE_CONFIG_REPOSITORY);
    balances = get(CHATBOT_PROVIDER_BALANCE_REPOSITORY);
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM "shared"."tenant_purge_work" WHERE "tenant_id" = ANY($1::uuid[])`, [
      seededTenantIds,
    ]);
    await ds.query(
      `DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1::uuid[])`,
      [seededTenantIds],
    );
    for (const table of PLATFORM_TABLES.filter((t) => t !== 'tenants')) {
      await ds.query(`DELETE FROM "platform"."${table}" WHERE "tenant_id" = ANY($1::uuid[])`, [
        seededTenantIds,
      ]);
    }
    await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, [
      seededTenantIds,
    ]);
    await app.close();
  });

  beforeEach(() => {
    frontend.failStrictTimes = 0;
    frontend.strictRevalidatedSlugs.length = 0;
    eventBus.published.length = 0;
  });

  async function seedTenant(): Promise<{ tenantId: string; slug: string; jobId: string }> {
    const slug = `purge-root-${uuidv7().slice(-12)}`;
    const tenant = new TenantBuilder().withSlug(slug).build();
    await tenants.save(tenant);
    seededTenantIds.push(tenant.id);
    const session = new ChatbotSessionBuilder().withTenantId(tenant.id).build();
    await sessions.save(session);
    await messages.save(
      new ChatbotMessageBuilder().withTenantId(tenant.id).withSessionId(session.id).build(),
    );
    await leadFormConfigs.save(new LeadFormConfigBuilder().withTenantId(tenant.id).build());
    await submissions.save(
      new LeadFormSubmissionBuilder()
        .withTenantId(tenant.id)
        .withAnswers([
          {
            questionId: uuidv7(),
            questionLabel: 'Origem',
            questionType: 'TEXT',
            answerValue: 'Indicação',
          },
        ])
        .build(),
    );
    await hotsiteConfigs.save(new HotsiteConfigBuilder().withTenantId(tenant.id).build());
    const jobId = uuidv7();
    await ds.query(
      `INSERT INTO "billing"."tenant_purge_jobs" ("id", "tenant_id", "reason", "status", "requested_at")
       VALUES ($1, $2, 'OPERATOR_REQUEST', 'IN_PROGRESS', now())`,
      [jobId, tenant.id],
    );
    return { tenantId: tenant.id, slug, jobId };
  }

  async function countRows(tenantId: string): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const table of PLATFORM_TABLES) {
      const column = table === 'tenants' ? 'id' : 'tenant_id';
      const [row] = (await ds.query(
        `SELECT count(*)::int AS n FROM "platform"."${table}" WHERE "${column}" = $1`,
        [tenantId],
      )) as Array<{ n: number }>;
      counts[table] = row?.n ?? 0;
    }
    return counts;
  }

  async function workRow(tenantId: string, jobId: string) {
    const [row] = (await ds.query(
      `SELECT "checkpoint", "completed_at", "counts" FROM "shared"."tenant_purge_work"
       WHERE "tenant_id" = $1 AND "job_id" = $2 AND "participant" = 'PLATFORM'`,
      [tenantId, jobId],
    )) as Array<{ checkpoint: Record<string, unknown>; completed_at: Date | null; counts: object }>;
    return row;
  }

  const run = (tenantId: string, jobId: string) =>
    useCase.execute({ tenantId, purgeJobId: jobId, correlationId: 'corr-purge-root' });

  it('covers every platform table, so a new one cannot be left out of the purge', async () => {
    const rows = (await ds.query(
      `SELECT "table_name" AS "name" FROM "information_schema"."tables"
       WHERE "table_schema" = 'platform' AND "table_type" = 'BASE TABLE'`,
    )) as Array<{ name: string }>;

    // chatbot_provider_balance is platform-wide, not tenant data.
    expect(rows.map((row) => row.name).sort()).toEqual(
      [...PLATFORM_TABLES, 'chatbot_provider_balance'].sort(),
    );
  });

  it('removes the tenant with its chatbot, lead-form and hotsite data, keeps the global balance, and leaves tenant B untouched', async () => {
    const a = await seedTenant();
    const b = await seedTenant();
    // The balance table is platform-wide and other specs reset it, so this spec seeds its row
    // right before the purge, under a provider name of its own, and removes it in `finally`.
    await balances.saveBalance(
      new ChatbotProviderBalanceBuilder().withProvider(BALANCE_PROVIDER).build(),
    );
    try {
      const before = await countRows(a.tenantId);
      expect(Object.values(before).every((n) => n >= 1)).toBe(true);

      const result = await run(a.tenantId, a.jobId);

      expect(result).toEqual({ status: 'COMPLETED' });
      expect(Object.values(await countRows(a.tenantId)).every((n) => n === 0)).toBe(true);
      expect(Object.values(await countRows(b.tenantId)).every((n) => n >= 1)).toBe(true);
      expect(await balances.findByProvider(BALANCE_PROVIDER)).not.toBeNull();
      const completion = eventBus.published.find((e) => e instanceof TenantPurgeContextCompleted);
      expect(completion?.data).toMatchObject({ participant: 'PLATFORM', purgeJobId: a.jobId });
    } finally {
      await ds.query(`DELETE FROM "platform"."chatbot_provider_balance" WHERE "provider" = $1`, [
        BALANCE_PROVIDER,
      ]);
    }
  });

  it('revalidates the released slug only after the delete committed', async () => {
    const a = await seedTenant();
    const rowsWhenCalled: number[] = [];
    const original = frontend.revalidateOrThrow.bind(frontend);
    frontend.revalidateOrThrow = async (slug) => {
      const rows = (await ds.query(`SELECT 1 FROM "platform"."tenants" WHERE "id" = $1`, [
        a.tenantId,
      ])) as unknown[];
      rowsWhenCalled.push(rows.length);
      return original(slug);
    };

    await run(a.tenantId, a.jobId);

    frontend.revalidateOrThrow = original;
    expect(rowsWhenCalled).toEqual([0]);
    expect(frontend.strictRevalidatedSlugs).toEqual([a.slug]);
  });

  it('keeps the slug in the checkpoint when revalidation fails and finishes on redelivery', async () => {
    const a = await seedTenant();
    frontend.failStrictTimes = 1;

    await expect(run(a.tenantId, a.jobId)).rejects.toThrow('revalidation failed');

    const afterFailure = await workRow(a.tenantId, a.jobId);
    expect(afterFailure?.checkpoint).toEqual({ releasedSlug: a.slug });
    expect(afterFailure?.completed_at).toBeNull();
    expect((await countRows(a.tenantId))['tenants']).toBe(0);

    const result = await run(a.tenantId, a.jobId);

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(frontend.strictRevalidatedSlugs).toEqual([a.slug]);
    const done = await workRow(a.tenantId, a.jobId);
    expect(done?.checkpoint).toEqual({});
    expect(done?.completed_at).not.toBeNull();
  });

  it('rethrows a batch failure and leaves the tenants row in place', async () => {
    const a = await seedTenant();
    const failing = jest
      .spyOn(hotsiteConfigs, 'deleteByTenantBatch')
      .mockRejectedValueOnce(new Error('batch failed'));

    await expect(run(a.tenantId, a.jobId)).rejects.toThrow('batch failed');
    failing.mockRestore();

    expect((await countRows(a.tenantId))['tenants']).toBe(1);
    expect((await workRow(a.tenantId, a.jobId))?.completed_at).toBeNull();
    expect(frontend.strictRevalidatedSlugs).toEqual([]);
  });

  it('a second delivery after completion deletes nothing again and republishes the completion with a new event id', async () => {
    const a = await seedTenant();
    await run(a.tenantId, a.jobId);
    const first = eventBus.published.find((e) => e instanceof TenantPurgeContextCompleted);

    const replay = await run(a.tenantId, a.jobId);

    expect(replay).toEqual({ status: 'REPLAYED' });
    const completions = eventBus.published.filter((e) => e instanceof TenantPurgeContextCompleted);
    expect(completions).toHaveLength(2);
    expect(completions[1]?.eventId).not.toBe(first?.eventId);
    expect(frontend.strictRevalidatedSlugs).toEqual([a.slug]);
  });

  it('frees the slug at once: a re-registered tenant gets a new id and the old id is not served from the cache', async () => {
    const a = await seedTenant();
    expect((await tenants.findById(a.tenantId))?.slug.value).toBe(a.slug);

    await run(a.tenantId, a.jobId);
    const reregistered = new TenantBuilder().withSlug(a.slug).build();
    await tenants.save(reregistered);
    seededTenantIds.push(reregistered.id);

    expect(await tenants.findById(a.tenantId)).toBeNull();
    expect((await tenants.findBySlug(a.slug))?.id).toBe(reregistered.id);
    expect(reregistered.id).not.toBe(a.tenantId);
  });
});
