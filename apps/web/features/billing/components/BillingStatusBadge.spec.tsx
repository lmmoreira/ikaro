// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BillingChargeStatus } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import type { BillingBadgeKey } from '../model/billing-view-model';
import { BillingStatusBadge, ChargeStatusBadge } from './BillingStatusBadge';

describe('BillingStatusBadge', () => {
  it.each<[BillingBadgeKey, string, string]>([
    ['TRIAL', 'Em teste', 'Trial'],
    ['ACTIVE', 'Ativa', 'Active'],
    ['PAST_DUE', 'Em atraso', 'Past due'],
    ['SUSPENDED', 'Suspensa', 'Suspended'],
    ['CANCELING', 'Cancelando', 'Canceling'],
    ['EXEMPT', 'Isenta', 'Exempt'],
  ])('labels %s in both locales', (badge, pt, en) => {
    const { unmount } = renderWithIntl(<BillingStatusBadge badge={badge} />);
    expect(screen.getByTestId('billing-status-badge')).toHaveTextContent(pt);
    unmount();

    renderWithIntl(<BillingStatusBadge badge={badge} />, { locale: 'en' });
    expect(screen.getByTestId('billing-status-badge')).toHaveTextContent(en);
  });
});

describe('ChargeStatusBadge', () => {
  it.each<[BillingChargeStatus, string]>([
    ['PENDING', 'Pendente'],
    ['PAID', 'Pago'],
    ['OVERDUE', 'Vencida'],
    ['FAILED', 'Falhou'],
    ['CANCELED', 'Cancelada'],
    ['REFUNDED', 'Reembolsada'],
    ['CHARGEBACK', 'Chargeback'],
  ])('labels %s', (status, label) => {
    renderWithIntl(<ChargeStatusBadge status={status} />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
