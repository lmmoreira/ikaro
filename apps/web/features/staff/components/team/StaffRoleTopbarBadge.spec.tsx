// @vitest-environment jsdom
import { beforeEach, describe, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { expectTopbarBadge } from '@/shells/dashboard/components/topbar-status-badge.fixture';
import { StaffRoleTopbarBadge } from './StaffRoleTopbarBadge';

const badgeSlot = document.createElement('div');

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({ badgeSlot }),
}));

beforeEach(() => badgeSlot.replaceChildren());

describe('StaffRoleTopbarBadge', () => {
  it.each([
    ['MANAGER', 'pt-BR', 'Gerente'],
    ['STAFF', 'pt-BR', 'Equipe'],
    ['MANAGER', 'en', 'Manager'],
    ['STAFF', 'en', 'Staff'],
  ] as const)('draws a %s (%s) as %s in the slate tone', (role, locale, label) => {
    renderWithIntl(<StaffRoleTopbarBadge role={role} />, { locale });

    expectTopbarBadge(badgeSlot, label, 'slate');
  });
});
