// @vitest-environment jsdom
import { beforeEach, describe, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { expectTopbarBadge } from '@/shells/dashboard/components/topbar-status-badge.fixture';
import { RecurringTopbarBadge } from './RecurringTopbarBadge';

const badgeSlot = document.createElement('div');

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({ badgeSlot }),
}));

beforeEach(() => badgeSlot.replaceChildren());

describe('RecurringTopbarBadge', () => {
  it.each([
    ['PENDING_APPROVAL', 'pt-BR', 'Recorrência · Pendente', 'yellow'],
    ['ACTIVE', 'pt-BR', 'Recorrência · Ativa', 'success'],
    ['ENDED', 'pt-BR', 'Recorrência · Encerrada', 'slate'],
    ['CANCELLED', 'pt-BR', 'Recorrência · Cancelada', 'neutral'],
    ['PENDING_APPROVAL', 'en', 'Recurrence · Pending', 'yellow'],
    ['ACTIVE', 'en', 'Recurrence · Active', 'success'],
    ['ENDED', 'en', 'Recurrence · Ended', 'slate'],
    ['CANCELLED', 'en', 'Recurrence · Cancelled', 'neutral'],
  ] as const)('draws %s (%s) as %s in the %s tone', (status, locale, label, tone) => {
    renderWithIntl(<RecurringTopbarBadge status={status} />, { locale });

    expectTopbarBadge(badgeSlot, label, tone);
  });
});
