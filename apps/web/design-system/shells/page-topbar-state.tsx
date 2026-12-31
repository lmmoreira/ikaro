import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { StaffRoleTopbarBadge } from '@/features/staff/components/team/StaffRoleTopbarBadge';
import { useDashboardTopbarStatus } from '@/shells/dashboard/components/topbar-status-context';
import type { PageTopbarState } from './variants';

export interface PageTopbarStateProps {
  readonly state: PageTopbarState;
}

// Writes into the topbar what a drill-down page writes in the app (`StaffDetailPage`, `InviteForm`,
// `CustomerLoyaltyPage`): the back target and label, the page title and the role badge. It draws
// nothing of its own.
export function PageTopbarStateSetter({ state }: PageTopbarStateProps): React.JSX.Element | null {
  const t = useTranslations('dashboard');
  const status = useDashboardTopbarStatus();
  const back = state.back;
  const label = back === undefined ? null : t(back.labelKey);
  const setBackHref = status?.setBackHrefOverride;
  const setBackLabel = status?.setBackLabelOverride;
  const setTitle = status?.setPageTitleOverride;
  useEffect(() => {
    if (back === undefined) return;
    setBackHref?.(back.href);
    setBackLabel?.(label);
    setTitle?.(back.title);
  }, [back, label, setBackHref, setBackLabel, setTitle]);
  return state.staffRole === undefined ? null : <StaffRoleTopbarBadge role={state.staffRole} />;
}
