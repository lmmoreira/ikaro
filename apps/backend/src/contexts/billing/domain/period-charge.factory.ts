import type { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import { Charge } from './charge.aggregate';
import { ChargeLine } from './charge-line';
import { chargePriceKey } from './charge-price-key';
import { ChargeInvariantError } from './errors/billing-domain.error';
import type { SelectionEntry } from './plan-selection';
import type { Subscription } from './subscription.aggregate';
import type { IssuedPeriodWindow } from './subscription-issue-window';
import type { MinorAmount } from './value-objects/minor-amount.vo';

export interface PeriodChargeInput {
  subscription: Subscription;
  /** The items the period covers: the subscription's plan going forward (`subscription.selection`). */
  items: readonly SelectionEntry[];
  /** One resolved price per item, from the versions in force **on the period's start date**, keyed by `chargePriceKey`. */
  prices: ReadonlyMap<string, MinorAmount>;
  /** The period being issued, as `Subscription.advanceToNextPeriod()` returned it. */
  window: IssuedPeriodWindow;
}

export interface PeriodChargeRebuildInput {
  subscription: Subscription;
  /** The plan going forward from the period's start (`subscription.selection` after the save). */
  items: readonly SelectionEntry[];
  /** One resolved price per item, from the versions in force on the period's start date. */
  prices: ReadonlyMap<string, MinorAmount>;
  /** The unpaid charge being replaced: its service period and due date carry over. */
  replacing: Charge;
}

/**
 * Builds the `PERIOD` charge of one service period (UC-113 step 1 to 3): the lines are the items
 * the period covers, each priced from the version in force on the period's **start date** (an
 * invoice issued early uses its future period's price), the due date is the period's first day and
 * the provider account is the subscription's. The single place the period-charge rule lives, next
 * to `RecoveryChargeFactory`. Domain code: it takes already-resolved inputs and never calls a use
 * case, so the caller resolves the prices through `GetFeaturePriceAtUseCase`'s lookup.
 */
export class PeriodChargeFactory {
  static build(input: PeriodChargeInput): Charge {
    const { subscription, items, prices, window } = input;
    return PeriodChargeFactory.create(subscription, items, prices, {
      periodStart: window.periodStart,
      periodEnd: window.periodEnd,
      dueDate: window.periodStart,
    });
  }

  /**
   * The replacement of an unpaid `PERIOD` charge a plan save cancelled (UC-136 main flow 3): the
   * same service period and due date, the new lines at the versions in force on the period's start.
   * It advances nothing: `next_due_date` moved when the original was issued, and the caller saves the
   * old charge `CANCELED` first because `UQ_billing_charges_period` ignores cancelled rows.
   */
  static rebuild(input: PeriodChargeRebuildInput): Charge {
    const { subscription, items, prices, replacing } = input;
    if (replacing.kind !== 'PERIOD' || !replacing.periodStart || !replacing.periodEnd) {
      throw new ChargeInvariantError('Only a PERIOD charge with a service period can be rebuilt');
    }
    return PeriodChargeFactory.create(subscription, items, prices, {
      periodStart: replacing.periodStart,
      periodEnd: replacing.periodEnd,
      dueDate: replacing.dueDate,
    });
  }

  private static create(
    subscription: Subscription,
    items: readonly SelectionEntry[],
    prices: ReadonlyMap<string, MinorAmount>,
    dates: { periodStart: CalendarDate; periodEnd: CalendarDate; dueDate: CalendarDate },
  ): Charge {
    const lines = items.map((item) => {
      const unitPrice = prices.get(chargePriceKey(item.featureKey, item.tier));
      // A missing price is never answered with a zero: the caller's price lookup failed.
      if (!unitPrice) {
        throw new ChargeInvariantError(`No price resolved for ${item.featureKey} ${item.tier}`);
      }
      return ChargeLine.create({ featureKey: item.featureKey, tier: item.tier, unitPrice });
    });
    return Charge.create({
      tenantId: subscription.tenantId,
      subscriptionId: subscription.id,
      merchantProfileKey: subscription.merchantProfileKey,
      kind: 'PERIOD',
      ...dates,
      lines,
      currency: subscription.currency,
    });
  }
}
