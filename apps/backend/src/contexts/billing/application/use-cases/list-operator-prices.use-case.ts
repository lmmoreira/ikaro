import { Inject, Injectable } from '@nestjs/common';
import type { FeatureKey } from '@ikaro/validation';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import { todayInTimezone } from '../../../../shared/utils/calendar-date';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import type { FeaturePriceCycle, FeatureTier } from '../../domain/feature-price.aggregate';
import {
  FEATURE_PRICE_REPOSITORY,
  IFeaturePriceRepository,
} from '../ports/feature-price-repository.port';

export interface ListOperatorPricesUseCaseInput {
  countryCode: string;
}

export interface OperatorPriceItem {
  featureKey: FeatureKey;
  tier: FeatureTier;
  cycle: FeaturePriceCycle;
  currency: string;
  /** What a subscriber pays today; `null` when every version of the price starts later. */
  amountMinor: number | null;
  /** Whether a new selection may pick it ("Oferecido" / "Não oferecido a novos"). */
  selectable: boolean;
  /** The next live version (announced or not), earliest first; `null` when none is pending. */
  upcoming: { amountMinor: number; effectiveFrom: string; announcedAt: string | null } | null;
}

export interface ListOperatorPricesUseCaseResult {
  countryCode: string;
  currency: string;
  items: OperatorPriceItem[];
}

/**
 * UC-112, the owner's dashboard list: every price of a country, offered or not, with what it costs
 * today and its next pending version. The selectable-prices read omits hidden prices and shows only
 * announced next versions, so it cannot serve the operator. "Today" is the date in the country's
 * own default timezone, read from the injected clock (the dev clock moves it like the rest of
 * Billing). A malformed or unknown country is `CountryCode`'s own `400`.
 */
@Injectable()
export class ListOperatorPricesUseCase {
  constructor(
    @Inject(FEATURE_PRICE_REPOSITORY) private readonly prices: IFeaturePriceRepository,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(input: ListOperatorPricesUseCaseInput): Promise<ListOperatorPricesUseCaseResult> {
    const countryCode = CountryCode.create(input.countryCode);
    const at = CalendarDate.create(
      todayInTimezone(countryCode.spec.defaultTimezone, this.clock.now()),
    );
    const prices = await this.prices.findAllByCountry(countryCode);
    const items = prices.map((price): OperatorPriceItem => {
      const current = price.versionInForceAt(at);
      const next = price.pendingVersionsAfter(at)[0];
      return {
        featureKey: price.featureKey,
        tier: price.tier,
        cycle: price.cycle,
        currency: price.currency,
        amountMinor: current ? current.amount.amountMinor : null,
        selectable: price.selectable,
        upcoming: next
          ? {
              amountMinor: next.amount.amountMinor,
              effectiveFrom: next.effectiveFrom.value,
              announcedAt: next.announcedAt ? next.announcedAt.toISOString() : null,
            }
          : null,
      };
    });
    items.sort(
      (a, b) =>
        a.featureKey.localeCompare(b.featureKey) ||
        a.tier.localeCompare(b.tier) ||
        a.cycle.localeCompare(b.cycle),
    );
    return { countryCode: countryCode.value, currency: countryCode.spec.currency, items };
  }
}
