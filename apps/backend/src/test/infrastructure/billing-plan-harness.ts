import { PeriodChargeIssuer } from '../../contexts/billing/application/services/period-charge-issuer.service';
import { PlanChangeChargePlanner } from '../../contexts/billing/application/services/plan-change-charge-planner.service';
import { ProviderChargeReissueService } from '../../contexts/billing/application/services/provider-charge-reissue.service';
import { RecoveryChargePlanner } from '../../contexts/billing/application/services/recovery-charge-planner.service';
import { ConfirmPlanUseCase } from '../../contexts/billing/application/use-cases/confirm-plan.use-case';
import { SavePlanUseCase } from '../../contexts/billing/application/use-cases/save-plan.use-case';
import { FeaturePriceBuilder, FeaturePriceVersionBuilder } from '../builders/billing';
import { createSweepHarness } from './billing-sweep-harness';
import { InMemoryBillingBookingPort } from './in-memory-billing-booking.port';
import { InMemoryBookableUntilLock } from './in-memory-bookable-until-lock';

/**
 * The in-memory wiring of the plan save and the trial confirm (UC-136): the sweep harness's fake
 * provider, repositories and real cancellation / creation services, with the real planner, the
 * provider re-issue service, the issuer and both use cases on top. Prices: HOTSITE R$ 49,00 (the
 * sweep harness's), BOOKING R$ 39,00 and LOYALTY R$ 29,00, all `STANDARD`, in force since January.
 */
export function createPlanHarness() {
  const base = createSweepHarness();
  const booking = new InMemoryBillingBookingPort();
  const bookableLock = new InMemoryBookableUntilLock();
  const chargePlanner = new PlanChangeChargePlanner(
    base.charges,
    base.prices,
    new RecoveryChargePlanner(base.charges, base.prices),
  );
  const reissue = new ProviderChargeReissueService(base.cancellation, base.creation);
  const issuer = new PeriodChargeIssuer(
    base.subscriptions,
    base.accounts,
    base.charges,
    base.prices,
    base.txManager,
    base.clock,
    base.creation,
  );
  const savePlan = new SavePlanUseCase(
    base.subscriptions,
    base.accounts,
    base.charges,
    base.prices,
    booking,
    bookableLock,
    base.txManager,
    base.clock,
    chargePlanner,
    reissue,
    issuer,
  );
  const confirmPlan = new ConfirmPlanUseCase(
    base.subscriptions,
    base.accounts,
    base.txManager,
    base.clock,
    issuer,
  );

  for (const [featureKey, amountMinor] of [
    ['BOOKING', 3900],
    ['LOYALTY', 2900],
  ] as const) {
    base.prices.seed(
      new FeaturePriceBuilder()
        .withFeatureKey(featureKey)
        .withVersions([
          new FeaturePriceVersionBuilder()
            .withAmountMinor(amountMinor)
            .withEffectiveFrom('2026-01-01')
            .build(),
        ])
        .build(),
    );
  }

  return { ...base, booking, bookableLock, chargePlanner, reissue, issuer, savePlan, confirmPlan };
}
