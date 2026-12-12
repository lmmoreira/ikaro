import { Inject, Injectable } from '@nestjs/common';
import type { FeatureKey } from '@ikaro/validation';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { todayInTimezone } from '../../../../shared/utils/calendar-date';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import { NoPriceForCountryError } from '../../domain/errors/billing-domain.error';
import {
  PriceAlreadyExistsError,
  PriceCurrencyMismatchError,
} from '../../domain/errors/feature-price-change.errors';
import { FeaturePrice, type FeatureTier } from '../../domain/feature-price.aggregate';
import { MinorAmount } from '../../domain/value-objects/minor-amount.vo';
import { assertCyclesAvailable } from '../helpers/price-adjustment.helper';
import {
  FEATURE_PRICE_REPOSITORY,
  IFeaturePriceRepository,
} from '../ports/feature-price-repository.port';

interface PriceKeyInput {
  featureKey: FeatureKey;
  countryCode: string;
  tier: FeatureTier;
  /** Only `MONTHLY` is sold until slice H; any other value is `422 BILLING_CYCLE_NOT_AVAILABLE`. */
  cycle: string;
  operator: string;
  reason: string;
  correlationId: string;
}

export interface CreateFeaturePriceUseCaseCreateInput extends PriceKeyInput {
  kind: 'CREATE';
  amountMinor: number;
  currency: string;
}

export interface CreateFeaturePriceUseCaseHideInput extends PriceKeyInput {
  kind: 'HIDE';
}

export type CreateFeaturePriceUseCaseInput =
  CreateFeaturePriceUseCaseCreateInput | CreateFeaturePriceUseCaseHideInput;

export type CreateFeaturePriceUseCaseResult =
  | { kind: 'CREATED'; priceId: string; versionId: string }
  | { kind: 'HIDDEN'; priceId: string; selectable: false };

/**
 * UC-112: the operator creates a price (a feature × country × tier × cycle with its first amount)
 * or hides one from new selection. A new price takes effect today in the country's own timezone,
 * is not announced (no tenant holds it) and has no notice rule. A hidden price keeps renewing for
 * the subscribers who already have it; turning one back on is not part of this use case. It touches
 * no subscription, so it has no dry run.
 */
@Injectable()
export class CreateFeaturePriceUseCase {
  private readonly logger = new AppLogger(CreateFeaturePriceUseCase.name);

  constructor(
    @Inject(FEATURE_PRICE_REPOSITORY) private readonly prices: IFeaturePriceRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(input: CreateFeaturePriceUseCaseInput): Promise<CreateFeaturePriceUseCaseResult> {
    assertCyclesAvailable([input.cycle]);
    const country = CountryCode.create(input.countryCode);
    return input.kind === 'CREATE' ? this.create(input, country) : this.hide(input, country);
  }

  private async create(
    input: CreateFeaturePriceUseCaseCreateInput,
    country: CountryCode,
  ): Promise<CreateFeaturePriceUseCaseResult> {
    const { currency: countryCurrency, defaultTimezone } = country.spec;
    if (input.currency !== countryCurrency) {
      throw new PriceCurrencyMismatchError(
        `Currency ${input.currency} does not match ${country.value} (${countryCurrency})`,
      );
    }
    const amount = MinorAmount.create(input.amountMinor, input.currency);
    const today = CalendarDate.create(todayInTimezone(defaultTimezone, this.clock.now()));
    return this.txManager.run(async () => {
      if (await this.prices.findByNaturalKey(input.featureKey, country, input.tier, 'MONTHLY')) {
        throw new PriceAlreadyExistsError();
      }
      const price = FeaturePrice.create({
        id: uuidv7(),
        featureKey: input.featureKey,
        countryCode: country,
        tier: input.tier,
        cycle: 'MONTHLY',
        currency: input.currency,
        selectable: true,
      });
      const versionId = uuidv7();
      price.addVersion({
        id: versionId,
        amount,
        effectiveFrom: today,
        announcedAt: null,
        createdBy: input.operator,
        reason: input.reason,
        batchId: null,
      });
      // A concurrent create of the same key loses at the unique key and surfaces as the same error.
      await this.prices.save(price);
      return { kind: 'CREATED' as const, priceId: price.id, versionId };
    });
  }

  private async hide(
    input: CreateFeaturePriceUseCaseHideInput,
    country: CountryCode,
  ): Promise<CreateFeaturePriceUseCaseResult> {
    return this.txManager.run(async () => {
      // B-P1: the same row lock the percentage and exact changes take, so a hide never interleaves
      // with a change that is reading this price.
      const [price] = await this.prices.findByCountryForUpdate(
        country,
        await this.idsOf(input, country),
      );
      if (!price) throw new NoPriceForCountryError(input.featureKey, input.tier);
      if (price.selectable) {
        price.setSelectable(false);
        await this.prices.save(price);
        this.logger.log('billing_feature_price_hidden', {
          priceId: price.id,
          featureKey: price.featureKey,
          countryCode: country.value,
          tier: price.tier,
          operator: input.operator,
          reason: input.reason,
          correlationId: input.correlationId,
        });
      }
      return { kind: 'HIDDEN' as const, priceId: price.id, selectable: false as const };
    });
  }

  // The price row's id, found by its natural key before the lock; an unknown key locks nothing.
  private async idsOf(
    input: CreateFeaturePriceUseCaseHideInput,
    country: CountryCode,
  ): Promise<string[]> {
    const found = await this.prices.findByNaturalKey(
      input.featureKey,
      country,
      input.tier,
      'MONTHLY',
    );
    return found ? [found.id] : [];
  }
}
