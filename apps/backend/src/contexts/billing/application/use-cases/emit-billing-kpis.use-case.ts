import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import {
  BILLING_KPI_REPOSITORY,
  IBillingKpiRepository,
} from '../ports/billing-kpi-repository.port';
import {
  IOperatorAuditRepository,
  OPERATOR_AUDIT_REPOSITORY,
} from '../ports/operator-audit-repository.port';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The trailing window of every rolling KPI, and of the operator-intervention count (30 days). */
const WINDOW_DAYS = 7;
const INTERVENTION_WINDOW_DAYS = 30;

export interface EmitBillingKpisUseCaseInput {
  now: Date;
  correlationId: string;
}

export interface EmitBillingKpisUseCaseResult {
  /** `false` when a read failed: the failure is logged and never thrown (it must not fail the host job). */
  emitted: boolean;
}

// A zero denominator is "nothing to rate" (no tenants, no events), a defined 0, never NaN or a throw.
const ratio = (numerator: number, denominator: number): number =>
  denominator === 0 ? 0 : numerator / denominator;

const round = (value: number): number => Math.round(value * 10_000) / 10_000;

/**
 * M26-S36: the daily `billing_kpi_daily` line. Each value is a **rolling figure computed here**
 * (trailing 7 days, 30 for the operator interventions), never a daily snapshot the dashboard would
 * have to sum, and the dashboard shows the latest line. The KPIs that come from an event stream
 * (paid with no manual action, payment to reactivation time, reconcile corrections) are read from
 * their own log lines, not from here: `billing_charge_paid` for the first two and the per-charge
 * `billing_reconcile_drift` and `billing_reconcile_drift_unapplied` lines of the daily pass for the
 * corrections (the run line's `drifted` is a per-run total over every scope).
 *
 * Involuntary churn is a documented approximation: the subscription status at the start of the window
 * is not stored, so the denominator is the subscriptions active now plus those suspended in the window.
 */
@Injectable()
export class EmitBillingKpisUseCase {
  private readonly logger = new AppLogger(EmitBillingKpisUseCase.name);

  constructor(
    @Inject(BILLING_KPI_REPOSITORY) private readonly kpiRepository: IBillingKpiRepository,
    @Inject(OPERATOR_AUDIT_REPOSITORY) private readonly audit: IOperatorAuditRepository,
  ) {}

  async execute(input: EmitBillingKpisUseCaseInput): Promise<EmitBillingKpisUseCaseResult> {
    const { now, correlationId } = input;
    try {
      const reading = await this.kpiRepository.read({
        since: new Date(now.getTime() - WINDOW_DAYS * DAY_MS),
        staleBefore: new Date(now.getTime() - DAY_MS),
      });
      const interventions = await this.audit.countSince(
        new Date(now.getTime() - INTERVENTION_WINDOW_DAYS * DAY_MS),
      );
      this.logger.log('billing_kpi_daily', {
        correlationId,
        windowDays: WINDOW_DAYS,
        activeSubscriptions: reading.activeSubscriptions,
        involuntarilySuspended: reading.involuntarilySuspended,
        involuntaryChurnRate: round(
          ratio(
            reading.involuntarilySuspended,
            reading.activeSubscriptions + reading.involuntarilySuspended,
          ),
        ),
        webhookEvents: reading.webhookEvents,
        webhookProcessingP95Ms:
          reading.webhookProcessingP95Ms === null ? 0 : Math.round(reading.webhookProcessingP95Ms),
        staleCreations: reading.staleCreations,
        staleProviderCancels: reading.staleProviderCancels,
        openExceptions: reading.staleCreations + reading.staleProviderCancels,
        operatorInterventions: interventions,
        interventionWindowDays: INTERVENTION_WINDOW_DAYS,
        operatorInterventionsPer100: round(ratio(interventions, reading.activeSubscriptions) * 100),
      });
      return { emitted: true };
    } catch (err) {
      this.logger.error('billing_kpi_daily_failed', err instanceof Error ? err.stack : undefined, {
        correlationId,
        error: err instanceof Error ? err.message : String(err),
      });
      return { emitted: false };
    }
  }
}
