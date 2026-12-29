import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useDashboardTopbarStatus } from '@/shells/dashboard/components/topbar-status-context';
import type { PageTopbarState } from './variants';

export interface PageTopbarStateProps {
  readonly state: PageTopbarState;
}

// Writes into the topbar what a drill-down page writes in the app (`StaffDetailPage`,
// `CustomerLoyaltyPage`): the back target and label and the page title. It draws nothing.
export function PageTopbarStateSetter({ state }: PageTopbarStateProps): null {
  const t = useTranslations('dashboard');
  const status = useDashboardTopbarStatus();
  const label = t(state.backLabelKey);
  const setBackHref = status?.setBackHrefOverride;
  const setBackLabel = status?.setBackLabelOverride;
  const setTitle = status?.setPageTitleOverride;
  useEffect(() => {
    setBackHref?.(state.backHref);
    setBackLabel?.(label);
    setTitle?.(state.title);
  }, [state, label, setBackHref, setBackLabel, setTitle]);
  return null;
}
