import { TenantPurgeContextCompleted } from '../../../../shared/purge/events/tenant-purge-context-completed.event';
import { BatchEraser } from '../../../../shared/purge/batch-eraser';
import { TenantPurgeCompletionPublisher } from '../../../../shared/purge/tenant-purge-completion.publisher';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import { TenantPurgeWorkTransitions } from '../../../../shared/purge/tenant-purge-work.transitions';
import {
  ChatbotMessageBuilder,
  ChatbotSessionBuilder,
  HotsiteConfigBuilder,
  LeadFormConfigBuilder,
  LeadFormSubmissionBuilder,
  TenantBuilder,
} from '../../../../test/builders/platform';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryFrontendRevalidationPort } from '../../../../test/infrastructure/in-memory-frontend-revalidation.port';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTenantPurgeDispatchValidator } from '../../../../test/infrastructure/in-memory-tenant-purge-dispatch-validator';
import { InMemoryTenantPurgeWorkRepository } from '../../../../test/infrastructure/in-memory-tenant-purge-work.repository';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryChatbotMessageRepository } from '../../../../test/repositories/platform/in-memory-chatbot-message.repository';
import { InMemoryChatbotSessionRepository } from '../../../../test/repositories/platform/in-memory-chatbot-session.repository';
import { InMemoryHotsiteConfigRepository } from '../../../../test/repositories/platform/in-memory-hotsite-config.repository';
import { InMemoryLeadFormConfigRepository } from '../../../../test/repositories/platform/in-memory-lead-form-config.repository';
import { InMemoryLeadFormSubmissionRepository } from '../../../../test/repositories/platform/in-memory-lead-form-submission.repository';
import { InMemoryTenantRepository } from '../../../../test/repositories/platform/in-memory-tenant.repository';
import { PurgeTenantRootUseCase } from './purge-tenant-root.use-case';

const SLUG = 'purged-spa';

function build() {
  const txManager = new InMemoryTransactionManager();
  const outbox = new InMemoryOutboxPublisher(txManager);
  const workRepo = new InMemoryTenantPurgeWorkRepository();
  const clock = new AdvanceableClock(new Date('2026-12-01T10:00:00.000Z'));
  const transitions = new TenantPurgeWorkTransitions(
    txManager,
    workRepo,
    clock,
    outbox,
    new TenantPurgeCompletionPublisher(outbox),
  );
  const work = new TenantPurgeWorkService(
    new InMemoryTenantPurgeDispatchValidator(),
    txManager,
    workRepo,
    clock,
    transitions,
    new BatchEraser(),
  );
  const messages = new InMemoryChatbotMessageRepository();
  const sessions = new InMemoryChatbotSessionRepository();
  const submissions = new InMemoryLeadFormSubmissionRepository();
  const leadFormConfigs = new InMemoryLeadFormConfigRepository();
  const hotsiteConfigs = new InMemoryHotsiteConfigRepository();
  const tenants = new InMemoryTenantRepository();
  const frontend = new InMemoryFrontendRevalidationPort();
  const useCase = new PurgeTenantRootUseCase(
    work,
    messages,
    sessions,
    submissions,
    leadFormConfigs,
    hotsiteConfigs,
    tenants,
    frontend,
  );
  return {
    useCase,
    messages,
    sessions,
    submissions,
    leadFormConfigs,
    hotsiteConfigs,
    tenants,
    frontend,
    workRepo,
    outbox,
  };
}

const input = (tenantId: string) => ({
  tenantId,
  purgeJobId: 'job-1',
  correlationId: 'corr-1',
});

async function seed(world: ReturnType<typeof build>, tenantId: string, slug: string) {
  await world.tenants.save(new TenantBuilder().withId(tenantId).withSlug(slug).build());
  const session = new ChatbotSessionBuilder().withTenantId(tenantId).build();
  await world.sessions.save(session);
  await world.messages.save(
    new ChatbotMessageBuilder().withTenantId(tenantId).withSessionId(session.id).build(),
  );
  await world.submissions.save(new LeadFormSubmissionBuilder().withTenantId(tenantId).build());
  await world.leadFormConfigs.save(new LeadFormConfigBuilder().withTenantId(tenantId).build());
  await world.hotsiteConfigs.save(new HotsiteConfigBuilder().withTenantId(tenantId).build());
}

describe('PurgeTenantRootUseCase', () => {
  it('erases the children child-first and the tenants row last, with counts per table', async () => {
    const world = build();
    await seed(world, 'tenant-a', SLUG);
    const log: string[] = [];
    world.messages.erasureLog = log;
    world.sessions.erasureLog = log;
    world.submissions.erasureLog = log;
    world.leadFormConfigs.erasureLog = log;
    world.hotsiteConfigs.erasureLog = log;
    const deleteTenant = world.tenants.delete.bind(world.tenants);
    world.tenants.delete = async (id) => {
      log.push('tenants');
      return deleteTenant(id);
    };

    const result = await world.useCase.execute(input('tenant-a'));

    expect(result).toEqual({ status: 'COMPLETED' });
    const firstCalls = [...new Set(log)];
    expect(firstCalls).toEqual([
      'chatbot_messages',
      'chatbot_sessions',
      'lead_form_submission_question_refs',
      'lead_form_answers',
      'lead_form_submissions',
      'lead_form_configs',
      'hotsite_configs',
      'tenants',
    ]);
    const completion = world.outbox.published.find(
      (event): event is TenantPurgeContextCompleted => event instanceof TenantPurgeContextCompleted,
    );
    expect(completion?.data).toMatchObject({
      participant: 'PLATFORM',
      counts: {
        chatbot_messages: 1,
        chatbot_sessions: 1,
        lead_form_submissions: 1,
        lead_form_configs: 1,
        hotsite_configs: 1,
        tenants: 1,
      },
    });
    expect(world.frontend.strictRevalidatedSlugs).toEqual([SLUG]);
  });

  it('keeps the released slug in the checkpoint across the terminating zero-row batch', async () => {
    const world = build();
    await seed(world, 'tenant-a', SLUG);
    world.frontend.failStrictTimes = 1;

    await expect(world.useCase.execute(input('tenant-a'))).rejects.toThrow('revalidation failed');

    expect(await world.tenants.findById('tenant-a')).toBeNull();
    const row = world.workRepo.get({
      tenantId: 'tenant-a',
      jobId: 'job-1',
      participant: 'PLATFORM',
    });
    expect(row?.checkpoint).toEqual({ releasedSlug: SLUG });
    expect(row?.completedAt).toBeNull();
  });

  it('retries a failed revalidation from the stored slug, deletes nothing again and completes', async () => {
    const world = build();
    await seed(world, 'tenant-a', SLUG);
    world.frontend.failStrictTimes = 1;
    await expect(world.useCase.execute(input('tenant-a'))).rejects.toThrow();

    const result = await world.useCase.execute(input('tenant-a'));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(world.frontend.strictRevalidatedSlugs).toEqual([SLUG]);
    const row = world.workRepo.get({
      tenantId: 'tenant-a',
      jobId: 'job-1',
      participant: 'PLATFORM',
    });
    expect(row?.checkpoint).toEqual({});
    expect(row?.counts.tenants).toBe(1);
  });

  it('completes without revalidating when the tenant row was already gone and no slug was captured', async () => {
    const world = build();

    const result = await world.useCase.execute(input('tenant-gone'));

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(world.frontend.strictRevalidatedSlugs).toEqual([]);
    expect(world.outbox.published.some((e) => e instanceof TenantPurgeContextCompleted)).toBe(true);
  });

  it("leaves another tenant's Platform data and root untouched", async () => {
    const world = build();
    await seed(world, 'tenant-a', SLUG);
    await seed(world, 'tenant-b', 'other-spa');

    await world.useCase.execute(input('tenant-a'));

    expect(await world.tenants.findById('tenant-b')).not.toBeNull();
    expect(await world.hotsiteConfigs.findByTenantId('tenant-b')).not.toBeNull();
    expect(await world.leadFormConfigs.findByTenantId('tenant-b')).not.toBeNull();
    expect(await world.hotsiteConfigs.findByTenantId('tenant-a')).toBeNull();
    expect(world.frontend.strictRevalidatedSlugs).toEqual([SLUG]);
  });
});
