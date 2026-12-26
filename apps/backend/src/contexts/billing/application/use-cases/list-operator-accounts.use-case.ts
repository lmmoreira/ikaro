import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITenantPurgeWorkRepository,
  TENANT_PURGE_WORK_REPOSITORY,
} from '../../../../shared/ports/tenant-purge-work-repository.port';
import {
  PURGE_PARTICIPANTS,
  type PurgeParticipant,
} from '../../../../shared/purge/purge-participants';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';

import type { PurgeFailureCode } from '../../../../shared/purge/tenant-purge-work.types';
import { operatorDeleteAvailability } from '../../domain/purge-admission';
import { parsePurgeLastError } from '../../domain/purge-failure';
import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import type { PurgeJobStatus } from '../../domain/tenant-purge-job.types';
import {
  BILLING_PLATFORM_PORT,
  type BillingTenantIdentity,
  type IBillingPlatformPort,
} from '../ports/billing-platform.port';
import { CHARGE_REPOSITORY, type IChargeRepository } from '../ports/charge-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../ports/tenant-purge-job-repository.port';
import {
  loadTenantBillingStatusEntries,
  type TenantBillingStatusEntry,
} from './list-tenant-billing-status.helpers';
import type {
  ListTenantBillingStatusUseCaseInput,
  TenantBillingStatusItem,
} from './list-tenant-billing-status.types';

export type ListOperatorAccountsUseCaseInput = ListTenantBillingStatusUseCaseInput;

/** A tenant's latest purge job as the operator's row shows it (UC-149). Never raw exception text or personal data. */
export interface OperatorPurgeJobView {
  id: string;
  status: PurgeJobStatus;
  reason: PurgeReason;
  requestedAt: string;
  completedParticipants: number;
  totalParticipants: number;
  steps: { participant: PurgeParticipant; completedAt: string }[];
  /** Only for a `FAILED` job whose `last_error` reads `[PARTICIPANT] CODE constraint`. */
  failedParticipant?: PurgeParticipant;
  failureCode?: PurgeFailureCode;
  failureConstraint?: string;
  /** In flight with no committed progress for `PURGE_STALL_MINUTES` (the retry is accepted). */
  stalled: boolean;
  /** The PROVIDER step ended with open charges it could not cancel (UC-132 A3). */
  providerIncomplete: boolean;
}

/** An account row of the owner's list: the billing facts of UC-111 plus the tenant's name and slug and its purge state. */
export interface OperatorAccountItem extends TenantBillingStatusItem {
  /** `null` when the tenant row is gone (an orphan subscription, or a purged tenant): the page still renders. */
  name: string | null;
  slug: string | null;
  purgeJob: OperatorPurgeJobView | null;
  /** The delete is offered now (UC-147): the same predicate the delete itself enforces. */
  canDelete: boolean;
  /** When the delete becomes available (a suspension younger than 24 h); `null` otherwise. */
  deleteAvailableAt: string | null;
  /** A charge still waits for the provider to confirm its cancel (M27-S11). */
  providerCancellationPending: boolean;
}

export interface ListOperatorAccountsUseCaseResult {
  items: OperatorAccountItem[];
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}

const IN_FLIGHT: ReadonlySet<PurgeJobStatus> = new Set(['REQUESTED', 'IN_PROGRESS']);

/**
 * UC-111, the owner's dashboard list: the same investigation page as the key-guarded
 * `GET /internal/billing/tenants`, with each tenant's name and slug added from ONE batched
 * Platform read keyed by the page's ids (never a join, never a read per row). An id Platform does
 * not know leaves its name and slug `null` instead of failing the page.
 *
 * M27-S18 adds each tenant's latest purge job (UC-149), `canDelete` / `deleteAvailableAt` (UC-147)
 * and the provider-cancel flag, every one a batched read of the page's own tenant ids. A tenant
 * whose latest job is `COMPLETED` leaves the ordinary list before pagination and totals; an exact
 * `tenantId` lookup still returns it (the purge keeps its `subscriptions` row), so an operator can
 * see the explicit COMPLETED job. A missing row never proves completion.
 */
@Injectable()
export class ListOperatorAccountsUseCase {
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(BILLING_PLATFORM_PORT) private readonly platform: IBillingPlatformPort,
    @Inject(TENANT_PURGE_JOB_REPOSITORY) private readonly jobs: ITenantPurgeJobRepository,
    @Inject(TENANT_PURGE_WORK_REPOSITORY) private readonly work: ITenantPurgeWorkRepository,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(
    input: ListOperatorAccountsUseCaseInput,
  ): Promise<ListOperatorAccountsUseCaseResult> {
    const now = this.clock.now();
    const { entries, pagination } = await loadTenantBillingStatusEntries(
      this.subscriptions,
      this.charges,
      now,
      input,
      { excludeCompletedPurge: input.tenantId === undefined },
    );
    const tenantIds = entries.map((entry) => entry.item.tenantId);
    const identities = await this.platform.getTenantIdentities(tenantIds);
    const byTenant = new Map(identities.map((identity) => [identity.tenantId, identity]));
    const purgeJobs = await this.loadPurgeJobs(tenantIds, now);
    return {
      pagination,
      items: entries.map((entry) =>
        toAccountItem(
          entry,
          byTenant.get(entry.item.tenantId),
          purgeJobs.get(entry.item.tenantId) ?? null,
          now,
        ),
      ),
    };
  }

  /** The latest job of each page tenant, with the work rows' last activity read only for an in-flight job. */
  private async loadPurgeJobs(
    tenantIds: readonly string[],
    now: Date,
  ): Promise<Map<string, OperatorPurgeJobView>> {
    const latestJobs = await this.jobs.findLatestByTenantIds(tenantIds);
    const workUpdates = await this.work.latestUpdatedAtByJobs(
      latestJobs
        .filter((job) => IN_FLIGHT.has(job.status))
        .map((job) => ({ tenantId: job.tenantId, jobId: job.id })),
    );
    const workByJob = new Map(workUpdates.map((u) => [`${u.tenantId}|${u.jobId}`, u.latest]));
    return new Map(
      latestJobs.map((job) => [
        job.tenantId,
        toPurgeJobView(job, workByJob.get(`${job.tenantId}|${job.id}`) ?? null, now),
      ]),
    );
  }
}

function toAccountItem(
  { summary, charges, item }: TenantBillingStatusEntry,
  identity: BillingTenantIdentity | undefined,
  purgeJob: OperatorPurgeJobView | null,
  now: Date,
): OperatorAccountItem {
  const availability = operatorDeleteAvailability(
    {
      status: summary.status,
      suspendedAt: summary.suspendedAt,
      exempt: summary.exempt,
      suspensionReason: summary.suspensionReason,
      hasEverPaid: summary.hasEverPaid,
      purgeRequestedAt: summary.purgeRequestedAt,
      isPlatformOwner: identity?.isPlatformOwner ?? false,
    },
    now,
  );
  return {
    ...item,
    name: identity?.name ?? null,
    slug: identity?.slug ?? null,
    purgeJob,
    // The delete reads the tenant first and refuses one that no longer exists, so a row with no
    // identity (an orphan subscription) never offers it.
    canDelete: identity !== undefined && availability.canDelete,
    deleteAvailableAt:
      identity === undefined ? null : (availability.availableAt?.toISOString() ?? null),
    providerCancellationPending: charges?.providerCancellationPending ?? false,
  };
}

function toPurgeJobView(
  job: TenantPurgeJob,
  latestWorkUpdatedAt: Date | null,
  now: Date,
): OperatorPurgeJobView {
  const failure = job.status === 'FAILED' ? parsePurgeLastError(job.lastError) : null;
  const provider = job.steps.find((step) => step.participant === 'PROVIDER');
  return {
    id: job.id,
    status: job.status,
    reason: job.reason,
    requestedAt: job.requestedAt.toISOString(),
    completedParticipants: job.steps.length,
    totalParticipants: PURGE_PARTICIPANTS.length,
    steps: job.steps.map((step) => ({
      participant: step.participant,
      completedAt: step.completedAt.toISOString(),
    })),
    ...(failure
      ? {
          failedParticipant: failure.participant,
          failureCode: failure.code,
          ...(failure.constraint ? { failureConstraint: failure.constraint } : {}),
        }
      : {}),
    stalled: job.isStalled(now, latestWorkUpdatedAt),
    providerIncomplete: typeof provider?.metadata?.warning === 'string',
  };
}
