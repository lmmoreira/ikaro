import { mapSequentially } from '../../../../shared/utils/sequential';
import type { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import type { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import { chargePriceKey } from '../../domain/charge-price-key';
import type { SelectionEntry } from '../../domain/plan-selection';
import type { MinorAmount } from '../../domain/value-objects/minor-amount.vo';
import type { IFeaturePriceRepository } from '../ports/feature-price-repository.port';
import { findFeaturePriceInForce } from './feature-price-lookup.helper';

/**
 * Each item's unit price from the version in force on a service period's start date, keyed by
 * `chargePriceKey`: what an invoice for that period is built from (UC-113 step 1). The one lookup
 * the issue job and the plan save's replacement charge share. A price that is not there throws
 * `FeaturePriceNotFoundError`; the caller decides what that means (the job leaves the subscription
 * due, the save is protected because it priced the same selection first). One transaction
 * connection: the reads queue anyway, so they run one after another.
 */
export async function resolvePeriodStartPrices(
  prices: IFeaturePriceRepository,
  countryCode: CountryCode,
  items: readonly SelectionEntry[],
  periodStart: CalendarDate,
): Promise<ReadonlyMap<string, MinorAmount>> {
  const amounts = await mapSequentially(items, async (item) => {
    const { version } = await findFeaturePriceInForce(
      prices,
      item.featureKey,
      countryCode,
      item.tier,
      'MONTHLY',
      periodStart,
    );
    return [chargePriceKey(item.featureKey, item.tier), version.amount] as const;
  });
  return new Map(amounts);
}
