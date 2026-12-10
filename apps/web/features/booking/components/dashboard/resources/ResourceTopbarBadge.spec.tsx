// @vitest-environment jsdom
import { beforeEach, describe, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { expectTopbarBadge } from '@/shells/dashboard/components/topbar-status-badge.fixture';
import { ResourceTopbarBadge } from './ResourceTopbarBadge';

const badgeSlot = document.createElement('div');

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({ badgeSlot }),
}));

beforeEach(() => badgeSlot.replaceChildren());

describe('ResourceTopbarBadge', () => {
  it.each([
    ['LOCATION', 'pt-BR', 'Local'],
    ['STAFF', 'pt-BR', 'Profissional'],
    ['ROOM', 'pt-BR', 'Sala'],
    ['EQUIPMENT', 'pt-BR', 'Equipamento'],
    ['STAFF', 'en', 'Staff'],
    ['ROOM', 'en', 'Room'],
  ] as const)('draws a %s resource (%s) as %s in the slate tone', (type, locale, label) => {
    renderWithIntl(<ResourceTopbarBadge type={type} />, { locale });

    expectTopbarBadge(badgeSlot, label, 'slate');
  });
});
