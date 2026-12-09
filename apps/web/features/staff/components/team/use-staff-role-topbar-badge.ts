'use client';

import type { StaffRole } from '@ikaro/types';
import { useTranslations } from 'next-intl';
import { buildStaffRoleTopbarBadge } from '@/features/staff/model/staff-role-badge';
import { useTopbarBadge } from '@/shells/dashboard/components/use-topbar-badge';

// Shows a team member's role (Gerente/Equipe) in the dashboard topbar while the invite or edit page
// is mounted, following the role as the form changes it, and clears it on unmount.
export function useStaffRoleTopbarBadge(role: StaffRole): void {
  const t = useTranslations('dashboard.teamPage');

  useTopbarBadge(buildStaffRoleTopbarBadge(role, t));
}
