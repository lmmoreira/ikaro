import { Inject, Injectable } from '@nestjs/common';
import type { BillingPlanConfirmResult } from '../dtos/billing-results.dto';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { BillingAddressRequiredError } from '../../domain/errors/billing-domain.error';
import { loadSubscriptionForUpdate } from '../helpers/operator-billing.helpers';
import {
  BILLING_ACCOUNT_REPOSITORY,
  IBillingAccountRepository,
} from '../ports/billing-account-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { PeriodChargeIssuer } from '../services/period-charge-issuer.service';

export interface ConfirmPlanUseCaseInput {
  tenantId: string;
  correlationId: string;
}

export type ConfirmPlanUseCaseResult = BillingPlanConfirmResult;

/**
 * UC-136 A13, UC-130: the manager confirms the trial's default selection unchanged. One
 * transaction under B-R1: the aggregate refuses a subscription that is not a trial or is already
 * confirmed, and the billing identity must be billable (A10, the same rule as the save and the
 * issue job's hold, so the first invoice is never silently held). It changes no plan row and
 * publishes no event. After commit the first invoice is issued through `PeriodChargeIssuer`
 * (never another use case): the issuer re-checks that the trial is within the issue lead, so
 * outside it only `plan_confirmed_at` is set; a failure is left for the issue job.
 */
@Injectable()
export class ConfirmPlanUseCase {
  private readonly logger = new AppLogger(ConfirmPlanUseCase.name);

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly issuer: PeriodChargeIssuer,
  ) {}

  async execute(input: ConfirmPlanUseCaseInput): Promise<ConfirmPlanUseCaseResult> {
    const { tenantId, correlationId } = input;
    const confirmedAt = await this.confirmLocked(tenantId);
    await this.issuer.execute({ tenantId, correlationId }).catch((err: unknown) => {
      this.logger.error(
        'billing_first_invoice_issue_failed: left for the issue job',
        err instanceof Error ? err.stack : String(err),
        { tenantId },
      );
    });
    return { planConfirmedAt: confirmedAt.toISOString() };
  }

  private confirmLocked(tenantId: string): Promise<Date> {
    return this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, tenantId);
      const now = this.clock.now();
      subscription.confirmPlan(now);
      const account = await this.accounts.findByTenantId(tenantId);
      if (!account?.hasBillableIdentity()) throw new BillingAddressRequiredError();
      await this.subscriptions.save(subscription);
      return now;
    });
  }
}
