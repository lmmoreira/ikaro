import { Inject, Injectable } from '@nestjs/common';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkSession,
} from '../../../../shared/purge/tenant-purge-work.types';
import {
  CHATBOT_MESSAGE_REPOSITORY,
  IChatbotMessageRepository,
} from '../ports/chatbot-message-repository.port';
import {
  CHATBOT_SESSION_REPOSITORY,
  IChatbotSessionRepository,
} from '../ports/chatbot-session-repository.port';
import {
  FRONTEND_REVALIDATION_PORT,
  IFrontendRevalidationPort,
} from '../ports/frontend-revalidation.port';
import {
  HOTSITE_CONFIG_REPOSITORY,
  IHotsiteConfigRepository,
} from '../ports/hotsite-config-repository.port';
import {
  ILeadFormConfigRepository,
  LEAD_FORM_CONFIG_REPOSITORY,
} from '../ports/lead-form-config-repository.port';
import {
  ILeadFormSubmissionRepository,
  LEAD_FORM_SUBMISSION_REPOSITORY,
} from '../ports/lead-form-submission-repository.port';
import { ITenantRepository, TENANT_REPOSITORY } from '../ports/tenant-repository.port';

export interface PurgeTenantRootUseCaseInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
}

export type PurgeTenantRootUseCaseResult = ExecuteTenantPurgeWorkResult;

/** Where the released slug waits in the work row's checkpoint until the frontend is revalidated. */
const RELEASED_SLUG_KEY = 'releasedSlug';

/**
 * The PLATFORM root step of a tenant purge (UC-132, M27-S14): runs only on
 * `TenantPurgeRootRequested`, after the eight other participants are recorded (the kit's admission
 * decides that). Erases the tenant's chatbot, lead-form and hotsite data child-first in bounded
 * batches, then the `tenants` row (the slug is free the moment that batch commits), then asks the
 * frontend to revalidate the released slug, and only then lets the kit finalize and publish the
 * ninth `TenantPurgeContextCompleted`.
 *
 * The slug is returned by the same statement that deletes the row and written to the checkpoint in
 * the same transaction (`eraseTable`'s `nextCheckpoint`), so a crash or a failed revalidation
 * redelivers with the slug still known; the kit clears the checkpoint when it finalizes.
 * `chatbot_provider_balance` is global and stays.
 */
@Injectable()
export class PurgeTenantRootUseCase {
  static readonly CONSUMER_NAME = 'purge-tenant-root-platform';

  constructor(
    private readonly work: TenantPurgeWorkService,
    @Inject(CHATBOT_MESSAGE_REPOSITORY) private readonly messages: IChatbotMessageRepository,
    @Inject(CHATBOT_SESSION_REPOSITORY) private readonly sessions: IChatbotSessionRepository,
    @Inject(LEAD_FORM_SUBMISSION_REPOSITORY)
    private readonly submissions: ILeadFormSubmissionRepository,
    @Inject(LEAD_FORM_CONFIG_REPOSITORY)
    private readonly leadFormConfigs: ILeadFormConfigRepository,
    @Inject(HOTSITE_CONFIG_REPOSITORY) private readonly hotsiteConfigs: IHotsiteConfigRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenants: ITenantRepository,
    @Inject(FRONTEND_REVALIDATION_PORT) private readonly frontend: IFrontendRevalidationPort,
  ) {}

  execute(input: PurgeTenantRootUseCaseInput): Promise<PurgeTenantRootUseCaseResult> {
    return this.work.execute({
      tenantId: input.tenantId,
      jobId: input.purgeJobId,
      participant: 'PLATFORM',
      correlationId: input.correlationId,
      phase: { kind: 'ROOT' },
      work: (session) => this.erase(input.tenantId, session),
    });
  }

  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    await this.eraseChildren(tenantId, session);
    const slug = await this.eraseRoot(tenantId, session);
    // After the delete committed, outside any transaction: a failure throws, the kit releases the
    // lease and the redelivery finds the slug in the checkpoint.
    if (slug) {
      await session.renewLease();
      await this.frontend.revalidateOrThrow(slug);
    }
  }

  private async eraseChildren(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    const steps: Array<[string, (limit: number) => Promise<number>]> = [
      ['chatbot_messages', (limit) => this.messages.deleteByTenantBatch(tenantId, limit)],
      ['chatbot_sessions', (limit) => this.sessions.deleteByTenantBatch(tenantId, limit)],
      [
        'lead_form_submission_question_refs',
        (limit) => this.submissions.deleteQuestionRefsByTenantBatch(tenantId, limit),
      ],
      [
        'lead_form_answers',
        (limit) => this.submissions.deleteAnswersByTenantBatch(tenantId, limit),
      ],
      ['lead_form_submissions', (limit) => this.submissions.deleteByTenantBatch(tenantId, limit)],
      ['lead_form_configs', (limit) => this.leadFormConfigs.deleteByTenantBatch(tenantId, limit)],
      ['hotsite_configs', (limit) => this.hotsiteConfigs.deleteByTenantBatch(tenantId, limit)],
    ];
    for (const [table, deleteBatch] of steps) {
      await session.eraseTable(table, deleteBatch);
    }
  }

  /** Deletes the root and returns the slug to revalidate: the one just released, or the one a previous delivery stored. */
  private async eraseRoot(
    tenantId: string,
    session: TenantPurgeWorkSession,
  ): Promise<string | null> {
    const stored = session.checkpoint[RELEASED_SLUG_KEY];
    let slug = typeof stored === 'string' ? stored : null;
    await session.eraseTable(
      'tenants',
      async () => {
        const released = await this.tenants.delete(tenantId);
        if (released === null) return 0;
        slug = released;
        return 1;
      },
      // The eraser calls the batch again to see zero rows: that call must keep the slug.
      () => (slug === null ? {} : { [RELEASED_SLUG_KEY]: slug }),
    );
    return slug;
  }
}
