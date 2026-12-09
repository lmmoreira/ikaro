import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useCustomerTopbarStatus } from './customer-topbar-status-context';

// A customer page shows "‹ <label>" in the topbar and follows `href` when it is clicked; the back
// is removed again when the page unmounts or its target changes. Without the customer shell's
// provider (a page rendered on its own) it does nothing.
export function useCustomerTopbarBack(href: string, label: string): void {
  const topbarStatus = useCustomerTopbarStatus();
  const setBackHrefOverride = topbarStatus?.setBackHrefOverride;
  const setBackLabelOverride = topbarStatus?.setBackLabelOverride;

  useEffect(() => {
    setBackHrefOverride?.(href);
    setBackLabelOverride?.(label);
    return () => {
      setBackHrefOverride?.(null);
      setBackLabelOverride?.(null);
    };
  }, [href, label, setBackHrefOverride, setBackLabelOverride]);
}

// The back of the account's list pages (recurring reservations, alerts): "‹ Agendamentos", the tab
// they are reached from. The label is the tab's own (`customer.nav.bookings`).
export function useCustomerBackToBookings(tenantSlug: string): void {
  const t = useTranslations('customer');
  useCustomerTopbarBack(`/${tenantSlug}/my-account/bookings`, t('nav.bookings'));
}
