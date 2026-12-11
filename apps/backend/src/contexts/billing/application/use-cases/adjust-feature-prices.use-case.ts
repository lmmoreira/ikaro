import { Inject, Injectable } from '@nestjs/common';
import type { FeatureKey } from '@ikaro/validation';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { todayInTimezone } from '../../../../shared/utils/calendar-date';
import { mapSequentially } from '../../../../shared/utils/sequential';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import { PriceBatchChangedError } from '../../domain/errors/feature-price-change.errors';
import type { FeatureTier, FeaturePrice } from '../../domain/feature-price.aggregate';
import {
  type AdjustmentPlan,
  type AdjustmentRequest,
  assertCyclesAvailable,
  assertNotice,
  assertSomethingChanges,
  buildAdjustmentPlan,
  requiredNoticeDays,
} from '../helpers/price-adjustment.helper';
import {
  FEATURE_PRICE_REPOSITORY,
  IFeaturePriceRepository,
} from '../ports/feature-price-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import {
  PriceChangeApplierService,
  type PriceChangeBatch,
  type TenantTotalsSample,
} from '../services/price-change-applier.service';

export interface AdjustFeaturePricesUseCaseInput {
  countryCode: string;
  /** Non-zero, above -90, at most +100, at most 2 decimals (checked at the request boundary). */
  percent: number;
  /** Each new amount is rounded half-up to a multiple of this many minor units; 1 is exact to the cent. */
  roundToMinor: number;
  /** `YYYY-MM-DD`: the service-period start from which the new amounts are invoiced. */
  effectiveFrom: string;
  /** Default: every cycle sold (only `MONTHLY` exists until slice H). */
  cycles?: readonly string[];
  exclude?: readonly { featureKey: FeatureKey; tier: FeatureTier }[];
  operator: string;
  reason: string;
  correlationId: string;
  /** The dry run's `previewHash`; the apply is refused (`409`) when the prices moved since. */
  expectedPreviewHash: string;
}

export type AdjustFeaturePricesPreviewInput = Omit<
  AdjustFeaturePricesUseCaseInput,
  'expectedPreviewHash'
>;

export interface AdjustFeaturePricesUseCaseResult {
  batchId: string;
  versions: number;
  affectedTenants: number;
  announced: true;
}

export interface AdjustFeaturePricesPreviewResult {
  batchPreview: {
    featureKey: string;
    tier: string;
    cycle: string;
    oldAmountMinor: number;
    newAmountMinor: number;
  }[];
  unchanged: { featureKey: string; tier: string; cycle: string; amountMinor: number }[];
  affectedTenants: number;
  sampleTenantTotals: TenantTotalsSample[];
  minNoticeDays: number;
  effectiveFrom: string;
  previewHash: string;
}

/**
 * UC-112: the operator's percentage adjustment of a country's prices, the normal way to raise them.
 * `preview` is the dry run and saves and sends nothing; `execute` applies, in ONE transaction: it
 * locks the country's price rows (B-P1), re-computes the plan and refuses the apply when its hash is
 * not the dry run's, writes one dated version per changed price (superseding the pending ones) and
 * announces the change to every affected tenant through the outbox. Versions and announcements
 * commit together or not at all. The dry run and the apply share the plan and the notice rule, so
 * the preview is what the apply does.
 */
@Injectable()
export class AdjustFeaturePricesUseCase {
  constructor(
    @Inject(FEATURE_PRICE_REPOSITORY) private readonly prices: IFeaturePriceRepository,
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly applier: PriceChangeApplierService,
  ) {}

  async preview(input: AdjustFeaturePricesPreviewInput): Promise<AdjustFeaturePricesPreviewResult> {
    const { country, today, effectiveFrom, request } = this.read(input);
    const prices = await this.prices.findAllByCountry(country);
    const plan = await this.planFor(prices, request, today);
    assertSomethingChanges(plan.changes);
    const minNoticeDays = requiredNoticeDays(plan.changes);
    assertNotice(today, effectiveFrom, minNoticeDays);
    const impact = await this.applier.impactOf(
      { countryCode: country, effectiveFrom, today, correlationId: input.correlationId },
      plan.changes,
      prices,
    );
    return {
      batchPreview: plan.changes.map(({ price, oldAmount, newAmount }) => ({
        featureKey: price.featureKey,
        tier: price.tier,
        cycle: price.cycle,
        oldAmountMinor: oldAmount.amountMinor,
        newAmountMinor: newAmount.amountMinor,
      })),
      unchanged: plan.unchanged.map(({ price, amount }) => ({
        featureKey: price.featureKey,
        tier: price.tier,
        cycle: price.cycle,
        amountMinor: amount.amountMinor,
      })),
      affectedTenants: impact.affectedTenants,
      sampleTenantTotals: impact.sampleTenantTotals,
      minNoticeDays,
      effectiveFrom: effectiveFrom.value,
      previewHash: plan.previewHash,
    };
  }

  async execute(input: AdjustFeaturePricesUseCaseInput): Promise<AdjustFeaturePricesUseCaseResult> {
    const { country, effectiveFrom, request } = this.read(input);
    return this.txManager.run(async () => {
      // B-P1: every price row of the country, locked in one ordered query. The plan and its hash are
      // computed only after the lock, from rows no other change can move until this one commits.
      const prices = await this.prices.findByCountryForUpdate(country);
      // The day is read after the lock (it can wait) and checked again after the fan-out below.
      const now = this.clock.now();
      const today = CalendarDate.create(todayInTimezone(country.spec.defaultTimezone, now));
      const plan = await this.planFor(prices, request, today);
      if (plan.previewHash !== input.expectedPreviewHash) throw new PriceBatchChangedError();
      assertSomethingChanges(plan.changes);
      assertNotice(today, effectiveFrom, requiredNoticeDays(plan.changes));

      const batch: PriceChangeBatch = {
        countryCode: country,
        effectiveFrom,
        today,
        correlationId: input.correlationId,
        batchId: uuidv7(),
        operator: input.operator,
        reason: input.reason,
        now,
      };
      const scheduled = this.applier.scheduleVersions(plan.changes, batch);
      await mapSequentially(scheduled, ({ price }) => this.prices.save(price));
      const affectedTenants = await this.applier.announce(batch, plan.changes, prices);
      // Notice is measured at commit: a fan-out that ran past local midnight rolls back.
      const committedOn = CalendarDate.create(
        todayInTimezone(country.spec.defaultTimezone, this.clock.now()),
      );
      assertNotice(committedOn, effectiveFrom, requiredNoticeDays(plan.changes));
      return {
        batchId: batch.batchId!,
        versions: scheduled.length,
        affectedTenants,
        announced: true as const,
      };
    });
  }

  private read(input: AdjustFeaturePricesPreviewInput): {
    country: CountryCode;
    today: CalendarDate;
    effectiveFrom: CalendarDate;
    request: AdjustmentRequest;
  } {
    const cycles = input.cycles ?? ['MONTHLY'];
    assertCyclesAvailable(cycles);
    const country = CountryCode.create(input.countryCode);
    return {
      country,
      // The country's own calendar day: "today" for notice and for the version in force.
      today: CalendarDate.create(todayInTimezone(country.spec.defaultTimezone, this.clock.now())),
      effectiveFrom: CalendarDate.create(input.effectiveFrom),
      request: {
        countryCode: country.value,
        percent: input.percent,
        roundToMinor: input.roundToMinor,
        effectiveFrom: input.effectiveFrom,
        cycles,
        exclude: input.exclude ?? [],
      },
    };
  }

  private async planFor(
    prices: readonly FeaturePrice[],
    request: AdjustmentRequest,
    today: CalendarDate,
  ): Promise<AdjustmentPlan> {
    const used = await this.subscriptions.listUsedPriceKeys(request.countryCode);
    return buildAdjustmentPlan(prices, used, request, today);
  }
}
