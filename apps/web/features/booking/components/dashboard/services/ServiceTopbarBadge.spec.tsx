// @vitest-environment jsdom
import { beforeEach, describe, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { expectTopbarBadge } from '@/shells/dashboard/components/topbar-status-badge.fixture';
import { ServiceTopbarBadge } from './ServiceTopbarBadge';

const badgeSlot = document.createElement('div');

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({ badgeSlot }),
}));

beforeEach(() => badgeSlot.replaceChildren());

describe('ServiceTopbarBadge', () => {
  it.each([
    [true, 'pt-BR', 'Ativo', 'success'],
    [false, 'pt-BR', 'Inativo', 'slate'],
    [true, 'en', 'Active', 'success'],
    [false, 'en', 'Inactive', 'slate'],
  ] as const)('draws isActive=%s (%s) as %s in the %s tone', (isActive, locale, label, tone) => {
    renderWithIntl(<ServiceTopbarBadge isActive={isActive} />, { locale });

    expectTopbarBadge(badgeSlot, label, tone);
  });
});
