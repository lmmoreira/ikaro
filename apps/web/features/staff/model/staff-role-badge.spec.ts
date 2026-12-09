import { describe, expect, it } from 'vitest';
import { buildStaffRoleTopbarBadge } from './staff-role-badge';

const t = (key: 'roleManager' | 'roleStaff') => (key === 'roleManager' ? 'Gerente' : 'Equipe');

describe('buildStaffRoleTopbarBadge', () => {
  it('shows a manager as Gerente in the slate tone', () => {
    expect(buildStaffRoleTopbarBadge('MANAGER', t)).toEqual({ label: 'Gerente', tone: 'slate' });
  });

  it('shows a staff member as Equipe in the slate tone', () => {
    expect(buildStaffRoleTopbarBadge('STAFF', t)).toEqual({ label: 'Equipe', tone: 'slate' });
  });
});
