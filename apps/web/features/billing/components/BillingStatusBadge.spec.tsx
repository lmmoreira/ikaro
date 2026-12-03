// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BillingChargeStatus } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { ChargeStatusBadge } from './BillingStatusBadge';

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
