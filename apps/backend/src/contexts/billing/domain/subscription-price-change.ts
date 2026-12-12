import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import type { PriceChangeEntry } from './events/subscription-price-change-announced.event';
import type { SelectionEntry } from './plan-selection';
import { SubscriptionInvariantError } from './errors/billing-domain.error';
import { nextAnchorDate } from './subscription-issue-window';
import type { SubscriptionCycle } from './subscription.types';

/** One price of the tenant's country, before and after the operator's change (equal when it is unchanged). */
export interface PriceChangeQuote {
  readonly featureKey: string;
  readonly tier: string;
  readonly oldAmountMinor: number;
  readonly newAmountMinor: number;
}

/** What `Subscription.previewPriceChange` is asked: the change's date, every quoted price and the paid-ahead fact. */
export interface PriceChangePreviewRequest {
  readonly effectiveFrom: CalendarDate;
  readonly quotes: readonly PriceChangeQuote[];
  /** Read only when `needsNextPeriodPaidForPriceChange` says so; `false` otherwise. */
  readonly nextPeriodPaid: boolean;
}

/** The request plus what the event itself carries. */
export interface PriceChangeAnnouncement extends PriceChangePreviewRequest {
  readonly batchId: string | null;
  readonly recipientEmail: string | null;
  readonly correlationId: string;
}

export interface PriceChangePreviewInput {
  /** The tenant's open-ended items: the plan going forward (`Subscription.selection`). */
  readonly selection: readonly SelectionEntry[];
  readonly cycle: SubscriptionCycle;
  readonly anchorDay: number;
  /** `Subscription.nextPeriodStart(nextPeriodPaid)`; `null` when the subscription has no period to name. */
  readonly nextPeriodStart: CalendarDate | null;
  readonly effectiveFrom: CalendarDate;
  readonly quotes: readonly PriceChangeQuote[];
}

/** What one tenant is told about a price change; computed from its own items only. */
export interface PriceChangePreview {
  readonly changes: PriceChangeEntry[];
  readonly oldMonthlyTotalMinor: number;
  readonly newMonthlyTotalMinor: number;
  readonly firstAffectedDueDate: CalendarDate;
}

/**
 * The first period start on or after `effectiveFrom`: the invoice that first carries the new
 * amount. One step from the next unpaid period lands on the renewal anchor; from there the periods
 * are the anchor day of each month, so the answer is the anchor of `effectiveFrom`'s own month or
 * of the next one, with no walk. Without a known period (nothing to name) the change simply applies
 * from its date. The caller keeps `effectiveFrom` inside `MAX_PRICE_EFFECTIVE_DATE`, so the next
 * month always exists.
 */
function firstDueOnOrAfter(
  nextPeriodStart: CalendarDate | null,
  effectiveFrom: CalendarDate,
  anchorDay: number,
): CalendarDate {
  if (nextPeriodStart === null) return effectiveFrom;
  if (!nextPeriodStart.isBefore(effectiveFrom)) return nextPeriodStart;
  const stepped = nextAnchorDate(nextPeriodStart.value, anchorDay);
  if (stepped >= effectiveFrom.value) return CalendarDate.reconstitute(stepped);
  const sameMonth = `${effectiveFrom.value.slice(0, 8)}${String(anchorDay).padStart(2, '0')}`;
  return CalendarDate.reconstitute(
    sameMonth >= effectiveFrom.value ? sameMonth : nextAnchorDate(sameMonth, anchorDay),
  );
}

function addExact(total: number, amountMinor: number): number {
  const sum = total + amountMinor;
  if (!Number.isSafeInteger(sum)) {
    throw new SubscriptionInvariantError('A tenant plan total is beyond the safe integer range');
  }
  return sum;
}

/**
 * Pure: what a list-price change does to one tenant's plan (UC-112). `null` when none of its open
 * items changes price, which means the tenant is not told. Only this tenant's own features appear in
 * `changes`; the totals are the sum of its open items at the old and at the new amounts.
 */
export function previewPriceChange(input: PriceChangePreviewInput): PriceChangePreview | null {
  const byKey = new Map(input.quotes.map((quote) => [`${quote.featureKey}:${quote.tier}`, quote]));
  const changes: PriceChangeEntry[] = [];
  let oldTotal = 0;
  let newTotal = 0;
  for (const { featureKey, tier } of input.selection) {
    const quote = byKey.get(`${featureKey}:${tier}`);
    if (!quote) {
      throw new SubscriptionInvariantError(`No price is quoted for ${featureKey} ${tier}`);
    }
    oldTotal = addExact(oldTotal, quote.oldAmountMinor);
    newTotal = addExact(newTotal, quote.newAmountMinor);
    if (quote.oldAmountMinor !== quote.newAmountMinor) {
      changes.push({
        featureKey,
        tier,
        cycle: input.cycle,
        oldAmountMinor: quote.oldAmountMinor,
        newAmountMinor: quote.newAmountMinor,
      });
    }
  }
  if (changes.length === 0) return null;
  return {
    changes,
    oldMonthlyTotalMinor: oldTotal,
    newMonthlyTotalMinor: newTotal,
    firstAffectedDueDate: firstDueOnOrAfter(
      input.nextPeriodStart,
      input.effectiveFrom,
      input.anchorDay,
    ),
  };
}
