import { InMemoryTenantPurgeJobRepository } from '../repositories/billing/in-memory-tenant-purge-job.repository';
import { CancelSubscriptionUseCase } from '../../contexts/billing/application/use-cases/cancel-subscription.use-case';
import { ReactivateSubscriptionUseCase } from '../../contexts/billing/application/use-cases/reactivate-subscription.use-case';
import { RecoveryChargePlanner } from '../../contexts/billing/application/services/recovery-charge-planner.service';
import { DiscardTrialUseCase } from '../../contexts/billing/application/use-cases/discard-trial.use-case';
import { InMemoryTenantPurgeFlag } from './in-memory-tenant-purge-flag';
import { SetTenantExemptUseCase } from '../../contexts/billing/application/use-cases/set-tenant-exempt.use-case';
import { InMemoryOperatorAuditRepository } from '../repositories/billing/in-memory-operator-audit.repository';
import { createPlanHarness } from './billing-plan-harness';

/**
 * The in-memory wiring of cancel and reactivate (UC-133, UC-134) and of the operator's exempt hook:
 * the plan harness (fake provider, repositories on one outbox, the real issuer, re-issue and
 * cancellation services) with the three use cases on top. Prices are the plan harness's.
 */
export function createCancelHarness() {
  const base = createPlanHarness();
  const recoveryPlanner = new RecoveryChargePlanner(base.charges, base.prices);
  const purgeJobs = new InMemoryTenantPurgeJobRepository();
  const cancel = new CancelSubscriptionUseCase(
    base.subscriptions,
    base.accounts,
    base.charges,
    base.txManager,
    base.clock,
    base.cancellation,
  );
  const reactivate = new ReactivateSubscriptionUseCase(
    base.subscriptions,
    base.accounts,
    base.charges,
    base.txManager,
    base.clock,
    purgeJobs,
    recoveryPlanner,
    base.reissue,
    base.issuer,
  );
  // Both rollout flags on; a spec turns one off with `purgeFlag.set(...)`.
  const purgeFlag = InMemoryTenantPurgeFlag.allOn();
  const discard = new DiscardTrialUseCase(
    base.subscriptions,
    base.platform,
    base.txManager,
    base.clock,
    purgeFlag,
  );
  const audits = new InMemoryOperatorAuditRepository();
  const setExempt = new SetTenantExemptUseCase(
    base.subscriptions,
    audits,
    base.txManager,
    base.clock,
    base.platform,
    { appEnv: 'local', platformOwnerSlug: 'ikaro' },
    base.charges,
    base.cancellation,
  );
  return {
    ...base,
    recoveryPlanner,
    purgeJobs,
    purgeFlag,
    cancel,
    discard,
    reactivate,
    setExempt,
    audits,
  };
}
