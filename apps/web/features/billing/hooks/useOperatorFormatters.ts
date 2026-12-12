import { useContext, useMemo } from 'react';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { toISODateInTimezone } from '@/shared/lib/formatting/date-utils';
import { createBillingFormatters, type BillingFormatters } from '../model/billing-format';

export interface OperatorFormatters extends BillingFormatters {
  // Today's calendar day (`YYYY-MM-DD`) in the owner's own time zone: what "40 days from today" counts from.
  readonly today: () => string;
}

// How the owner's price screens write money and dates: the owner's own locale, date format and time
// zone (the session's), and the currency of the country being edited (a country sells in one currency).
export function useOperatorFormatters(currency: string): OperatorFormatters {
  const { locale, dateFormat, timezone } = useContext(FormattingContext);
  return useMemo(
    () => ({
      ...createBillingFormatters({ locale, dateFormat, currency, timezone }),
      today: () => toISODateInTimezone(new Date(), timezone),
    }),
    [locale, dateFormat, currency, timezone],
  );
}
