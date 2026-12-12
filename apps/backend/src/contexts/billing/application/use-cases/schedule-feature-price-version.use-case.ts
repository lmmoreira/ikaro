import { Inject, Injectable } from '@nestjs/common';
import type { FeatureKey } from '@ikaro/validation';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { todayInTimezone } from '../../../../shared/utils/calendar-date';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import { NoPriceForCountryError } from '../../domain/errors/billing-domain.error';
import { PriceUnchangedError } from '../../domain/errors/feature-price-change.errors';
import type { FeaturePrice, FeatureTier } from '../../domain/feature-price.aggregate';
import { MinorAmount } from '../../domain/value-objects/minor-amount.vo';
import {
  assertNotice,
  type PricedChange,
  requiredNoticeDays,
} from '../helpers/price-adjustment.helper';
import {
  FEATURE_PRICE_REPOSITORY,
  IFeaturePriceRepository,
} from '../ports/feature-price-repository.port';
import {
  PriceChangeApplierService,
  type PriceChangeBatch,
} from '../services/price-change-applier.service';

export interface ScheduleFeaturePriceVersionUseCaseInput {
  featureKey: FeatureKey;
  countryCode: string;
  tier: FeatureTier;
  amountMinor: number;
  /** `YYYY-MM-DD`: the service-period start from which the new amount is invoiced. */
  effectiveFrom: string;
  operator: string;
  reason: string;
  correlationId: string;
}

export interface ScheduleFeaturePriceVersionUseCaseResult {
  versionId: string;
  affectedTenants: number;
  announced: true;
}

export interface ScheduleFeaturePriceVersionPreviewResult {
  affectedTenants: number;
  currency: string;
  oldAmountMinor: number;
  newAmountMinor: number;
  minNoticeDays: number;
  effectiveFrom: string;
}

/**
 * UC-112: the operator schedules one exact price for one feature × country × tier (a correction, or
 * a change that is not a percentage). `preview` is the dry run and saves and sends nothing;
 * `execute` writes the dated version (superseding the pending ones) and announces it to every
 * affected tenant in one transaction. It has no preview hash: the guards are the price-row lock and
 * the unique index on `(feature_price_id, effective_from)`. It shares the notice rule, the version
 * write and the fan-out with the percentage adjustment through `PriceChangeApplierService`.
 */
@Injectable()
export class ScheduleFeaturePriceVersionUseCase {
  constructor(
    @Inject(FEATURE_PRICE_REPOSITORY) private readonly prices: IFeaturePriceRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly applier: PriceChangeApplierService,
  ) {}

  async preview(
    input: ScheduleFeaturePriceVersionUseCaseInput,
  ): Promise<ScheduleFeaturePriceVersionPreviewResult> {
    const { country, today, effectiveFrom } = this.read(input);
    const prices = await this.prices.findAllByCountry(country);
    const change = this.changeFor(prices, input, today, effectiveFrom);
    const impact = await this.applier.impactOf(
      { countryCode: country, effectiveFrom, today, correlationId: input.correlationId },
      [change],
      prices,
    );
    return {
      affectedTenants: impact.affectedTenants,
      currency: change.newAmount.currency,
      oldAmountMinor: change.oldAmount.amountMinor,
      newAmountMinor: change.newAmount.amountMinor,
      minNoticeDays: requiredNoticeDays([change]),
      effectiveFrom: effectiveFrom.value,
    };
  }

  async execute(
    input: ScheduleFeaturePriceVersionUseCaseInput,
  ): Promise<ScheduleFeaturePriceVersionUseCaseResult> {
    const { country, effectiveFrom } = this.read(input);
    return this.txManager.run(async () => {
      // B-P1: the country's price rows, locked in one ordered query (the lock the percentage
      // adjustment takes), so two changes to the same price never interleave.
      const prices = await this.prices.findByCountryForUpdate(country);
      // The day is read after the lock (it can wait) and checked again after the fan-out below.
      const now = this.clock.now();
      const today = CalendarDate.create(todayInTimezone(country.spec.defaultTimezone, now));
      const change = this.changeFor(prices, input, today, effectiveFrom);
      const batch: PriceChangeBatch = {
        countryCode: country,
        effectiveFrom,
        today,
        correlationId: input.correlationId,
        batchId: null,
        operator: input.operator,
        reason: input.reason,
        now,
      };
      const [scheduled] = this.applier.scheduleVersions([change], batch);
      await this.prices.save(change.price);
      const affectedTenants = await this.applier.announce(batch, [change], prices);
      // Notice is measured at commit: a fan-out that ran past local midnight rolls back.
      const committedOn = CalendarDate.create(
        todayInTimezone(country.spec.defaultTimezone, this.clock.now()),
      );
      assertNotice(committedOn, effectiveFrom, requiredNoticeDays([change]));
      return { versionId: scheduled!.versionId, affectedTenants, announced: true as const };
    });
  }

  private read(input: ScheduleFeaturePriceVersionUseCaseInput): {
    country: CountryCode;
    today: CalendarDate;
    effectiveFrom: CalendarDate;
  } {
    const country = CountryCode.create(input.countryCode);
    return {
      country,
      today: CalendarDate.create(todayInTimezone(country.spec.defaultTimezone, this.clock.now())),
      effectiveFrom: CalendarDate.create(input.effectiveFrom),
    };
  }

  // The price the route names, its amount in force today, and the amount asked for; refuses a price
  // that does not exist or has no version in force, an amount that changes nothing and too little notice.
  private changeFor(
    prices: readonly FeaturePrice[],
    input: ScheduleFeaturePriceVersionUseCaseInput,
    today: CalendarDate,
    effectiveFrom: CalendarDate,
  ): PricedChange {
    const price = prices.find(
      (candidate) =>
        candidate.featureKey === input.featureKey &&
        candidate.tier === input.tier &&
        candidate.cycle === 'MONTHLY',
    );
    const inForce = price?.versionInForceAt(today);
    if (!price || !inForce) throw new NoPriceForCountryError(input.featureKey, input.tier);
    const newAmount = MinorAmount.create(input.amountMinor, price.currency);
    if (newAmount.amountMinor === inForce.amount.amountMinor) {
      throw new PriceUnchangedError('The amount is the one already in force');
    }
    const change: PricedChange = { price, oldAmount: inForce.amount, newAmount };
    assertNotice(today, effectiveFrom, requiredNoticeDays([change]));
    return change;
  }
}
