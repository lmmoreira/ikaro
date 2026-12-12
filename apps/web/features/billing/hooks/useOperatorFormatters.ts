import { useContext, useMemo } from 'react';
import { countrySpec } from '@ikaro/i18n';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { toISODateInTimezone } from '@/shared/lib/formatting/date-utils';
import { createBillingFormatters, type BillingFormatters } from '../model/billing-format';

export interface OperatorFormatters extends BillingFormatters {
  // Today's calendar day (`YYYY-MM-DD`): what "40 days from today" counts from. In the time zone of the
  // country being edited when one is given (the backend counts notice in that zone), else the owner's own.
  readonly today: () => string;
}

// How the owner's price screens write money and dates: the owner's own locale, date format and time
// zone (the session's), and the currency of the country being edited (a country sells in one currency).
export function useOperatorFormatters(currency: string, countryCode?: string): OperatorFormatters {
  const { locale, dateFormat, timezone } = useContext(FormattingContext);
  return useMemo(
    () => ({
      ...createBillingFormatters({ locale, dateFormat, currency, timezone }),
      today: () =>
        toISODateInTimezone(
          new Date(),
          countryCode === undefined ? timezone : countrySpec(countryCode).defaultTimezone,
        ),
    }),
    [locale, dateFormat, currency, timezone, countryCode],
  );
}
