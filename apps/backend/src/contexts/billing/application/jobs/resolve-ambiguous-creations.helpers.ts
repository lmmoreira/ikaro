import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import { mapSequentially } from '../../../../shared/utils/sequential';
import {
  AMBIGUOUS_CREATION_RUN_BUDGET_MS,
  BILLING_JOB_PAGE_SIZE,
  PROVIDER_CREATION_LEASE_MINUTES,
} from '../../domain/billing-constants';
import { pageThroughSelection } from '../helpers/page-through-selection';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import type { AmbiguousCreationRef } from '../ports/charge-repository.port';
import {
  type AmbiguousCreationResolution,
  AmbiguousCreationResolverService,
} from '../services/ambiguous-creation-resolver.service';

export interface ResolveAmbiguousCreationsStepInput {
  now: Date;
  correlationId: string;
}

export interface ResolveAmbiguousCreationsStepResult {
  /** The charges the selector returned (cancelled, creation never completed, lease expired). */
  scanned: number;
  resolved: number;
  abandoned: number;
  waiting: number;
  /** A lookup or a duplicate's cancel failed: left for the next run. */
  left: number;
  skipped: number;
  /** A charge whose resolution threw; logged with its id, and the run tried all the others. */
  failed: number;
  /** The run reached `AMBIGUOUS_CREATION_RUN_BUDGET_MS` before every charge was tried. */
  truncated: boolean;
  /** Every failure the run kept going past, in order. */
  failures: readonly unknown[];
}

interface Run {
  counts: Record<AmbiguousCreationResolution, number>;
  failures: unknown[];
  scanned: number;
  truncated: boolean;
  deadline: number;
}

/**
 * UC-140 step 1c (TD64): every charge cancelled while its provider creation call was in flight, whose
 * creation never completed and whose lease has expired, is looked up at the provider and settled by
 * `AmbiguousCreationResolverService`. The selection is cross-tenant and normally empty; a charge it
 * cannot settle yet stays selected, so the walk pages by keyset and a run that reaches its time
 * budget leaves the rest for the next hour.
 */
@Injectable()
export class ResolveAmbiguousCreationsStep {
  private readonly logger = new AppLogger(ResolveAmbiguousCreationsStep.name);

  constructor(
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    private readonly resolver: AmbiguousCreationResolverService,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(
    input: ResolveAmbiguousCreationsStepInput,
  ): Promise<ResolveAmbiguousCreationsStepResult> {
    const run: Run = {
      counts: { RESOLVED: 0, ABANDONED: 0, WAITING: 0, LEFT: 0, SKIPPED: 0 },
      failures: [],
      scanned: 0,
      truncated: false,
      deadline: this.clock.now().getTime() + AMBIGUOUS_CREATION_RUN_BUDGET_MS,
    };
    const attemptedBefore = new Date(
      input.now.getTime() - PROVIDER_CREATION_LEASE_MINUTES * 60_000,
    );

    await pageThroughSelection<AmbiguousCreationRef>({
      fetch: (last) =>
        this.charges.listAmbiguousCreationForJob(attemptedBefore, BILLING_JOB_PAGE_SIZE, last),
      shouldStop: () => run.truncated,
      onPage: (page) => this.resolvePage(page, run, input),
      onFailure: (error) => {
        run.failures.push(error);
      },
    });

    return {
      scanned: run.scanned,
      resolved: run.counts.RESOLVED,
      abandoned: run.counts.ABANDONED,
      waiting: run.counts.WAITING,
      left: run.counts.LEFT,
      skipped: run.counts.SKIPPED,
      failed: run.failures.length,
      truncated: run.truncated,
      failures: run.failures,
    };
  }

  // One charge's failure is kept and logged with its id, never thrown: the others still run.
  private async resolvePage(
    page: readonly AmbiguousCreationRef[],
    run: Run,
    input: ResolveAmbiguousCreationsStepInput,
  ): Promise<void> {
    run.scanned += page.length;
    await mapSequentially(page, async (ref) => {
      // Past the budget no further lookup starts; the charges not reached stay selected.
      if (this.clock.now().getTime() >= run.deadline) {
        run.truncated = true;
        return;
      }
      try {
        run.counts[await this.resolveOne(ref, input)] += 1;
      } catch (err) {
        run.failures.push(err);
        this.logger.error('billing_ambiguous_creation_resolve_failed', undefined, {
          tenantId: ref.tenantId,
          chargeId: ref.id,
          correlationId: input.correlationId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
  }

  private resolveOne(
    ref: AmbiguousCreationRef,
    input: ResolveAmbiguousCreationsStepInput,
  ): Promise<AmbiguousCreationResolution> {
    return this.resolver.resolve({
      tenantId: ref.tenantId,
      chargeId: ref.id,
      lastAttemptAt: ref.lastAttemptAt,
      correlationId: input.correlationId,
    });
  }
}
