import { Inject, Injectable } from '@nestjs/common';
import type { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import type { Charge } from '../../domain/charge.aggregate';
import { PeriodChargeFactory } from '../../domain/period-charge.factory';
import type { SelectionEntry } from '../../domain/plan-selection';
import type { Subscription } from '../../domain/subscription.aggregate';
import { sameSelection } from '../../domain/subscription-timeline';
import { resolvePeriodStartPrices } from '../helpers/period-start-prices.helper';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import {
  FEATURE_PRICE_REPOSITORY,
  IFeaturePriceRepository,
} from '../ports/feature-price-repository.port';
import { RecoveryChargePlanner } from './recovery-charge-planner.service';

/** An unpaid charge cancelled locally and the charge that replaces it; the caller saves both, old first. */
export interface ChargeReissue {
  cancelled: Charge;
  replacement: Charge;
}

export interface NextPeriodReissuePlan {
  /** A non-cancelled `PERIOD` charge exists from the effective date on (a trial's first invoice included). */
  periodChargeExists: boolean;
  reissue: ChargeReissue | null;
}

const linesOf = (charge: Charge): SelectionEntry[] =>
  charge.lines.map(({ featureKey, tier }) => ({ featureKey, tier }));

/**
 * What a plan save does to the invoice that is still unpaid (UC-136 main flow 3 and A14, UC-113):
 * the old charge goes `CANCELED` (flagged `provider_cancel_pending` when the provider knows it) and
 * a replacement `PENDING` is built in the same transaction, so a crash after commit never leaves a
 * period without a charge. It reads, locks the old charge (B-C1, after the caller's B-R1) and
 * builds only: the caller saves, and the provider calls follow after commit through
 * `ProviderChargeReissueService`. Nothing here is ever applied to a paid charge.
 */
@Injectable()
export class PlanChangeChargePlanner {
  constructor(
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(FEATURE_PRICE_REPOSITORY) private readonly prices: IFeaturePriceRepository,
    private readonly recoveryPlanner: RecoveryChargePlanner,
  ) {}

  /**
   * The next service period's unpaid `PERIOD` charge, rebuilt from the saved selection. It counts
   * only when its `period_start` is the effective date and it is still open; otherwise nothing is
   * re-issued and the issue job issues from the new selection.
   */
  async nextPeriod(
    subscription: Subscription,
    effectiveFrom: CalendarDate,
  ): Promise<NextPeriodReissuePlan> {
    const existing = await this.charges.findFirstPeriodCharge(
      subscription.tenantId,
      subscription.id,
      effectiveFrom.value,
    );
    if (existing === null) return { periodChargeExists: false, reissue: null };
    const atEffectiveDate = existing.periodStart?.value === effectiveFrom.value;
    if (!atEffectiveDate || !existing.open) return { periodChargeExists: true, reissue: null };
    const items = subscription.selection;
    if (sameSelection(linesOf(existing), items)) return { periodChargeExists: true, reissue: null };
    const old = await this.lockOpen(subscription.tenantId, existing.id);
    if (old === null) return { periodChargeExists: true, reissue: null };
    const prices = await resolvePeriodStartPrices(
      this.prices,
      subscription.countryCode,
      items,
      effectiveFrom,
    );
    this.cancelLocally(old);
    const replacement = PeriodChargeFactory.rebuild({
      subscription,
      items,
      prices,
      replacing: old,
    });
    return { periodChargeExists: true, reissue: { cancelled: old, replacement } };
  }

  /**
   * The open `RECOVERY` charge of a payment-suspended subscription, re-issued at the new amount
   * (A14); `null` when none is open. The caller has applied the selection first, so the planner
   * prices `subscription.selection` on the day.
   */
  async recovery(subscription: Subscription, now: Date): Promise<ChargeReissue | null> {
    const open = await this.charges.findOpenRecoveryBySubscription(
      subscription.tenantId,
      subscription.id,
    );
    if (open === null) return null;
    const old = await this.lockOpen(subscription.tenantId, open.id);
    if (old === null) return null;
    this.cancelLocally(old);
    const replacement = await this.recoveryPlanner.planReplacing(subscription, now);
    return { cancelled: old, replacement };
  }

  // B-C1 on a fresh read: the charge may have been settled since the unlocked read. The caller
  // holds B-R1, which every payment path takes first, so it cannot change again before commit.
  private async lockOpen(tenantId: string, chargeId: string): Promise<Charge | null> {
    const locked = await this.charges.findByIdForUpdate(tenantId, chargeId);
    return locked?.open ? locked : null;
  }

  private cancelLocally(charge: Charge): void {
    charge.cancel();
    if (charge.providerChargeId !== null) charge.markProviderCancelPending();
  }
}
