import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { mapSequentiallyIsolated } from '../../../../shared/utils/sequential-isolated';
import { BILLING_JOB_PAGE_SIZE } from '../../domain/billing-constants';
import { pageThroughSelection } from '../helpers/page-through-selection';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
  SweepDueRef,
} from '../ports/subscription-repository.port';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  type SweepTenantPurgeOutcome,
  SweepTenantPurgeUseCase,
} from '../use-cases/sweep-tenant-purge.use-case';

export interface RunTenantPurgeSweepJobInput {
  correlationId: string;
}

export interface RunTenantPurgeSweepJobResult {
  /** The subscriptions the selection returned and the sweep visited. */
  selected: number;
  outcomes: Partial<Record<SweepTenantPurgeOutcome, number>>;
  /** The subscriptions whose sweep threw (a failed selection page is counted apart in the run log). */
  failed: number;
}

/**
 * UC-132, the daily clean-up: it selects its own subscriptions (no tenant id in the trigger), pages
 * the selection by keyset until it is exhausted (a tenant warned and waiting stays selected, so asking
 * for the head again would starve the rows behind it) and sweeps each tenant once, in its own
 * transaction, through `SweepTenantPurgeUseCase`. One tenant's failure never stops the others: every
 * unit is tried, the run logs its one `billing_tenant_purge_run` line (S23's alerts read it) and then
 * rethrows the first failure, so the trigger message is nacked and redelivered. It has no rollout flag:
 * its scheduler job ships paused (M27-S23) and a manual trigger is a deliberate operator action.
 */
@Injectable()
export class RunTenantPurgeSweepJob {
  private readonly logger = new AppLogger(RunTenantPurgeSweepJob.name);

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly sweepTenant: SweepTenantPurgeUseCase,
  ) {}

  async run(input: RunTenantPurgeSweepJobInput): Promise<RunTenantPurgeSweepJobResult> {
    const now = this.clock.now();
    const result: RunTenantPurgeSweepJobResult = { selected: 0, outcomes: {}, failed: 0 };
    const failures: unknown[] = [];
    let selectionFailures = 0;
    await pageThroughSelection<SweepDueRef>({
      fetch: (after) =>
        this.subscriptions.findPurgeCandidatesForJob(now, BILLING_JOB_PAGE_SIZE, after),
      onPage: (page) => this.sweepPage(input, page, result),
      onFailure: (error, stage) => {
        failures.push(error);
        if (stage === 'SELECTION') selectionFailures += 1;
      },
    });
    this.logger.log('billing_tenant_purge_run', {
      correlationId: input.correlationId,
      ...result,
      selectionFailed: selectionFailures,
    });
    if (failures.length > 0) throw failures[0];
    return result;
  }

  private async sweepPage(
    input: RunTenantPurgeSweepJobInput,
    page: readonly SweepDueRef[],
    result: RunTenantPurgeSweepJobResult,
  ): Promise<void> {
    const tenantIds = [...new Set(page.map((ref) => ref.tenantId))];
    await mapSequentiallyIsolated(
      tenantIds,
      async (tenantId) => {
        result.selected += 1;
        const swept = await this.sweepTenant.execute({
          tenantId,
          correlationId: input.correlationId,
        });
        result.outcomes[swept.outcome] = (result.outcomes[swept.outcome] ?? 0) + 1;
      },
      {
        onFailure: (tenantId, err) => {
          result.failed += 1;
          this.logger.error('billing_tenant_purge_failed', undefined, {
            tenantId,
            correlationId: input.correlationId,
            error: err instanceof Error ? err.message : String(err),
          });
        },
        summarize: (failed) => `${failed.length} subscriptions failed the purge sweep`,
      },
    );
  }
}
