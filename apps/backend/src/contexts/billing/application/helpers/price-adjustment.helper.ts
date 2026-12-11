import { createHash } from 'node:crypto';
import { daysBetweenUTC } from '../../../../shared/utils/calendar-date';
import type { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import {
  CHARGE_ISSUE_LEAD_DAYS,
  PRICE_CHANGE_MIN_NOTICE_DAYS,
} from '../../domain/billing-constants';
import { MinorAmountValidationError } from '../../domain/errors/billing-domain.error';
import {
  PriceCycleNotAvailableError,
  PriceNoticeTooShortError,
  PriceUnchangedError,
} from '../../domain/errors/feature-price-change.errors';
import type { FeaturePrice } from '../../domain/feature-price.aggregate';
import { MinorAmount } from '../../domain/value-objects/minor-amount.vo';
import type { PriceKey } from '../ports/subscription-repository.port';

/** A price whose amount the operator changes, with the amounts either side of the change. */
export interface PricedChange {
  readonly price: FeaturePrice;
  readonly oldAmount: MinorAmount;
  readonly newAmount: MinorAmount;
}

/** A selected price that rounds to the amount it already has: left out of the batch, listed as such. */
export interface UnchangedPrice {
  readonly price: FeaturePrice;
  readonly amount: MinorAmount;
}

export interface AdjustmentRequest {
  readonly countryCode: string;
  readonly percent: number;
  readonly roundToMinor: number;
  /** `YYYY-MM-DD`. */
  readonly effectiveFrom: string;
  readonly cycles: readonly string[];
  readonly exclude: readonly PriceKey[];
}

export interface AdjustmentPlan {
  readonly changes: PricedChange[];
  readonly unchanged: UnchangedPrice[];
  readonly previewHash: string;
}

const BASIS_POINTS = 10_000;

/** Days of notice an increase needs: the Terms' promise plus the lead the invoice is issued ahead. */
export const INCREASE_MIN_NOTICE_DAYS = PRICE_CHANGE_MIN_NOTICE_DAYS + CHARGE_ISSUE_LEAD_DAYS;

/** A decrease needs only a future date: `effectiveFrom` after today. */
export const DECREASE_MIN_NOTICE_DAYS = 1;

/**
 * `amountMinor` raised by `percent`, rounded half-up to a multiple of `roundToMinor`. Integer
 * arithmetic throughout (the percent is held in basis points): a float percent of an integer amount
 * is how a price ends up one centavo off. `floor((2n + d) / 2d)` is round-half-up of `n / d`.
 */
export function adjustAmountMinor(
  amountMinor: number,
  percent: number,
  roundToMinor: number,
): number {
  const basisPoints = BigInt(Math.round(percent * 100));
  // BigInt: the product of a safe-integer amount and the basis points leaves the safe range long
  // before the final price does, and a float there would change money silently.
  const numerator = BigInt(amountMinor) * (BigInt(BASIS_POINTS) + basisPoints);
  const divisor = BigInt(BASIS_POINTS) * BigInt(roundToMinor);
  const units = (2n * numerator + divisor) / (2n * divisor);
  const exact = units * BigInt(roundToMinor);
  if (exact > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new MinorAmountValidationError(`The adjusted amount is out of range: ${exact}`);
  }
  const adjusted = Number(exact);
  if (adjusted <= 0) {
    throw new MinorAmountValidationError(
      `Adjusting ${amountMinor} by ${percent}% rounds to ${adjusted}: a price must stay above zero`,
    );
  }
  return adjusted;
}

/**
 * The notice a batch needs (UC-112 A4), checked once: 40 days when any price goes up, a future date
 * when every price goes down. Returns the minimum, which the dry run reports as `minNoticeDays`.
 */
export function requiredNoticeDays(
  changes: readonly Pick<PricedChange, 'oldAmount' | 'newAmount'>[],
): number {
  const raises = changes.some(
    (change) => change.newAmount.amountMinor > change.oldAmount.amountMinor,
  );
  return raises ? INCREASE_MIN_NOTICE_DAYS : DECREASE_MIN_NOTICE_DAYS;
}

export function assertNotice(
  today: CalendarDate,
  effectiveFrom: CalendarDate,
  minNoticeDays: number,
): void {
  if (daysBetweenUTC(today.value, effectiveFrom.value) < minNoticeDays) {
    throw new PriceNoticeTooShortError(minNoticeDays);
  }
}

/** Only `MONTHLY` is sold until slice H: a request naming another cycle is refused (UC-112 A3). */
export function assertCyclesAvailable(cycles: readonly string[]): void {
  const unavailable = cycles.find((cycle) => cycle !== 'MONTHLY');
  if (unavailable !== undefined) throw new PriceCycleNotAvailableError(unavailable);
}

/**
 * Every price of the country a percentage run reaches (UC-112): in force today, in a requested
 * cycle, not excluded, and either still offered or still held by a subscription (a hidden price
 * keeps renewing, so it keeps following the list).
 */
function selectPrices(
  prices: readonly FeaturePrice[],
  request: AdjustmentRequest,
  usedKeys: readonly PriceKey[],
  today: CalendarDate,
): FeaturePrice[] {
  const key = (item: PriceKey): string => `${item.featureKey}:${item.tier}`;
  const used = new Set(usedKeys.map(key));
  const excluded = new Set(request.exclude.map(key));
  return prices
    .filter(
      (price) =>
        request.cycles.includes(price.cycle) &&
        !excluded.has(key(price)) &&
        price.versionInForceAt(today) !== null &&
        (price.selectable || used.has(key(price))),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}

function canonicalRequest(request: AdjustmentRequest): Record<string, unknown> {
  return {
    countryCode: request.countryCode,
    percent: request.percent,
    roundToMinor: request.roundToMinor,
    effectiveFrom: request.effectiveFrom,
    cycles: [...request.cycles].sort((a, b) => a.localeCompare(b)),
    exclude: request.exclude
      .map(({ featureKey, tier }) => `${featureKey}:${tier}`)
      .sort((a, b) => a.localeCompare(b)),
  };
}

/**
 * A SHA-256 over the request and over every selected price (id, the version in force and its
 * amount, the new amount, the pending versions it would replace). Two runs agree only when nothing
 * the batch depends on moved, including the selected set itself.
 */
function previewHashOf(
  request: AdjustmentRequest,
  selected: readonly { price: FeaturePrice; inForceAmount: number; newAmount: number }[],
  today: CalendarDate,
): string {
  const rows = selected.map(({ price, inForceAmount, newAmount }) => ({
    id: price.id,
    inForceVersionId: price.versionInForceAt(today)?.id ?? null,
    inForceAmountMinor: inForceAmount,
    newAmountMinor: newAmount,
    pendingVersionIds: price.pendingVersionsAfter(today).map((version) => version.id),
  }));
  return createHash('sha256')
    .update(JSON.stringify({ request: canonicalRequest(request), prices: rows }))
    .digest('hex');
}

/**
 * Pure: what a percentage run would do to the country's prices. A price that rounds to its current
 * amount goes to `unchanged`; the rest are `changes`. The hash covers every selected price, changed
 * or not. Throws when a price would round to zero (a `400`); the caller decides what an empty
 * `changes` means.
 */
export function buildAdjustmentPlan(
  prices: readonly FeaturePrice[],
  usedKeys: readonly PriceKey[],
  request: AdjustmentRequest,
  today: CalendarDate,
): AdjustmentPlan {
  const selected = selectPrices(prices, request, usedKeys, today);
  const changes: PricedChange[] = [];
  const unchanged: UnchangedPrice[] = [];
  const hashed = selected.map((price) => {
    const inForce = price.versionInForceAt(today)!;
    const next = adjustAmountMinor(
      inForce.amount.amountMinor,
      request.percent,
      request.roundToMinor,
    );
    if (next === inForce.amount.amountMinor) {
      unchanged.push({ price, amount: inForce.amount });
    } else {
      changes.push({
        price,
        oldAmount: inForce.amount,
        newAmount: MinorAmount.create(next, price.currency),
      });
    }
    return { price, inForceAmount: inForce.amount.amountMinor, newAmount: next };
  });
  return { changes, unchanged, previewHash: previewHashOf(request, hashed, today) };
}

/** A percentage run that changes no price at all is refused (UC-112 A7). */
export function assertSomethingChanges(changes: readonly PricedChange[]): void {
  if (changes.length === 0) {
    throw new PriceUnchangedError('No price would change after rounding');
  }
}
