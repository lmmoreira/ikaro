'use client';

import type { StaffRole } from '@ikaro/types';
import { useTranslations } from 'next-intl';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';

interface StaffRoleTopbarBadgeProps {
  readonly role: StaffRole;
}

const ROLE_LABEL_KEY: Record<StaffRole, 'roleManager' | 'roleStaff'> = {
  MANAGER: 'roleManager',
  STAFF: 'roleStaff',
};

// A team member's role (Gerente or Equipe) in the dashboard topbar, following the role as the
// invite or edit form changes it.
export function StaffRoleTopbarBadge({ role }: StaffRoleTopbarBadgeProps): React.JSX.Element {
  const t = useTranslations('dashboard.teamPage');

  return <TopbarStatusBadge label={t(ROLE_LABEL_KEY[role])} tone="slate" />;
}
