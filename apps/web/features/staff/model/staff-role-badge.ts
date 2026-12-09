import type { StaffRole } from '@ikaro/types';
import type { BadgeTone } from '@/shared/components/ui/badge';

type StaffRoleTranslate = (key: 'roleManager' | 'roleStaff') => string;

// The dashboard topbar's badge for a team member's role, shared by the server layout (the invite
// route's first paint) and the invite and edit pages (a role that changes as the form does).
export function buildStaffRoleTopbarBadge(
  role: StaffRole,
  t: StaffRoleTranslate,
): { readonly label: string; readonly tone: BadgeTone } {
  return { label: role === 'MANAGER' ? t('roleManager') : t('roleStaff'), tone: 'slate' };
}
