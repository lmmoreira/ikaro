import { useContext, useMemo } from 'react';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { createBillingFormatters, type BillingFormatters } from '../model/billing-format';

// The page's locale and date format come from the dashboard formatting provider; the currency and
// the time zone come from the summary (the subscription's own), never from the tenant's display
// settings (Wave-4 rule 2).
export function useBillingFormatters(currency: string, timezone: string): BillingFormatters {
  const { locale, dateFormat } = useContext(FormattingContext);
  return useMemo(
    () => createBillingFormatters({ locale, dateFormat, currency, timezone }),
    [locale, dateFormat, currency, timezone],
  );
}
