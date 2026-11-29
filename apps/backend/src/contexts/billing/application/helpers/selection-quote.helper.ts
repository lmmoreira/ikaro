import type { FeatureKey } from '@ikaro/validation';
import type { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { NoPriceForCountryError } from '../../domain/errors/billing-domain.error';
import type { SelectionEntry } from '../../domain/plan-selection';
import type { Subscription } from '../../domain/subscription.aggregate';
import type { IFeaturePriceRepository } from '../ports/feature-price-repository.port';
import { priceSelection } from './priced-selection.helper';

/**
 * The total of `items` priced on `pricedOn`, or `BILLING_NO_PRICE_FOR_COUNTRY`. The one rule the plan
 * preview and the plan save share, so a preview and a save of the same selection can never answer
 * differently: a tier that is **newly picked** (`newlyPicked`) must have a *selectable* price in
 * force; one the tenant already holds keeps pricing at the version in force even if it was hidden
 * since (a hidden price still renews). A missing price is never a zero.
 */
export async function quoteSelection(
  prices: IFeaturePriceRepository,
  subscription: Subscription,
  items: readonly SelectionEntry[],
  newlyPicked: ReadonlySet<FeatureKey>,
  pricedOn: CalendarDate,
): Promise<number> {
  const priced = await priceSelection(
    prices,
    items,
    subscription.countryCode,
    subscription.cycle,
    pricedOn,
  );
  let total = 0;
  for (const { entry, price, amountMinor } of priced) {
    const hidden = newlyPicked.has(entry.featureKey) && price?.selectable !== true;
    if (amountMinor === null || hidden) {
      throw new NoPriceForCountryError(entry.featureKey, entry.tier);
    }
    total += amountMinor;
  }
  return total;
}
