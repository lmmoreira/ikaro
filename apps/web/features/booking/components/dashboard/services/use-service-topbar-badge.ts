'use client';

import { useTranslations } from 'next-intl';
import { buildServiceTopbarBadge } from '@/features/booking/model/topbar-badge';
import { useTopbarBadge } from '@/shells/dashboard/components/use-topbar-badge';

// Shows the service's Ativo/Inativo status in the dashboard topbar while a service page is mounted
// and clears it on unmount. Returns a setter for the page that changes the status after an action
// (a deactivation) without its own props changing.
export function useServiceTopbarBadge(isActive: boolean): (next: boolean) => void {
  const t = useTranslations('dashboard.servicesPage');
  const setBadge = useTopbarBadge(buildServiceTopbarBadge(isActive, t));

  return (next) => setBadge(buildServiceTopbarBadge(next, t));
}
