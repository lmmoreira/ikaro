import type { DateFormat } from '@ikaro/i18n';
import { utcDateFromISO } from '@/shared/lib/formatting/calendar-day';
import { toISODateInTimezone } from '@/shared/lib/formatting/date-utils';
import { formatMoney } from '@/shared/lib/formatting/format-money';
import { formatCalendarMonthYear, formatDate } from '@/shared/lib/formatting/format-time';
import { minorToMajor } from '@/shared/lib/formatting/minor-units';

// How the billing page writes money, calendar days and instants (Wave-4 rule 2, M26 plan). Nothing
// here reads the tenant's display currency or time zone: money is in the summary's currency, and an
// instant is read in the subscription's own zone (`summary.timezone`), never the browser's.
export interface BillingFormatInput {
  readonly locale: string;
  readonly dateFormat: DateFormat;
  readonly currency: string;
  readonly timezone: string;
}

export interface BillingFormatters {
  // An amount in minor units of the summary's currency.
  readonly money: (amountMinor: number) => string;
  // A calendar day (`YYYY-MM-DD`: `dueDate`, `nextDueDate`, `periodStart`): never shifted by a zone.
  readonly day: (isoDay: string) => string;
  // The local date of an instant (`trialEndsAt`, `suspendsAt`, `cancelAt`, `purgeAt`, `paidAt`).
  readonly instant: (isoInstant: string) => string;
  // The month and year of a calendar day.
  readonly monthYear: (isoDay: string) => string;
  // Whole calendar days from `now` to an instant, both read in the subscription's zone.
  readonly daysUntil: (isoInstant: string, now: Date) => number;
}

const MS_PER_DAY = 86_400_000;

export function createBillingFormatters(input: BillingFormatInput): BillingFormatters {
  const { locale, dateFormat, currency, timezone } = input;
  return {
    money: (amountMinor) => formatMoney(minorToMajor(amountMinor, currency), locale, currency),
    day: (isoDay) => formatDate(utcDateFromISO(isoDay), 'UTC', dateFormat),
    instant: (isoInstant) => formatDate(new Date(isoInstant), timezone, dateFormat),
    monthYear: (isoDay) => formatCalendarMonthYear(utcDateFromISO(isoDay), locale),
    daysUntil: (isoInstant, now) => {
      const target = utcDateFromISO(toISODateInTimezone(new Date(isoInstant), timezone));
      const today = utcDateFromISO(toISODateInTimezone(now, timezone));
      return Math.round((target.getTime() - today.getTime()) / MS_PER_DAY);
    },
  };
}
