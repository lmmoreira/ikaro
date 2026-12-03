// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { TopbarBillingBadge } from './TopbarBillingBadge';
import type { DashboardBillingStatus } from './topbar-status-context';

describe('TopbarBillingBadge', () => {
  it.each<[DashboardBillingStatus, string, string, string]>([
    ['TRIAL', 'Em teste', 'Trial', 'bg-blue-100'],
    ['ACTIVE', 'Ativa', 'Active', 'bg-green-100'],
    ['PAST_DUE', 'Em atraso', 'Past due', 'bg-orange-100'],
    ['SUSPENDED', 'Suspensa', 'Suspended', 'bg-destructive'],
    ['CANCELING', 'Cancelando', 'Canceling', 'bg-gray-100'],
    ['EXEMPT', 'Isenta', 'Exempt', 'bg-gray-100'],
  ])('labels %s in both locales with its tone', (status, pt, en, toneClass) => {
    const { unmount } = renderWithIntl(<TopbarBillingBadge status={status} />);
    expect(screen.getByTestId('billing-status-badge')).toHaveTextContent(pt);
    expect(screen.getByTestId('billing-status-badge')).toHaveClass(toneClass);
    unmount();

    renderWithIntl(<TopbarBillingBadge status={status} />, { locale: 'en' });
    expect(screen.getByTestId('billing-status-badge')).toHaveTextContent(en);
  });
});
