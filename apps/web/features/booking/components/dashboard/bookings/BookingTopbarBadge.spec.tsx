// @vitest-environment jsdom
import { describe, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { expectTopbarBadge } from '@/shells/dashboard/components/topbar-status-badge.fixture';
import { BookingTopbarBadge } from './BookingTopbarBadge';
import { BOOKING_TOPBAR_BADGE_CASES } from './topbar-badge.fixture';

const badgeSlot = document.createElement('div');

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({ badgeSlot }),
}));

describe('BookingTopbarBadge', () => {
  it.each(BOOKING_TOPBAR_BADGE_CASES)(
    'draws a %s booking in the topbar as its label and tone (%s)',
    (status, locale, label, tone) => {
      badgeSlot.replaceChildren();

      renderWithIntl(<BookingTopbarBadge status={status} />, { locale });

      expectTopbarBadge(badgeSlot, label, tone);
    },
  );
});
