// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { BILLING_TABS } from '../model/billing-tabs';
import { BillingTabLabel } from './BillingTabLabel';

describe('BillingTabLabel', () => {
  it.each([
    ['resumo', 'Resumo', 'Summary'],
    ['plano', 'Plano', 'Plan'],
    ['cobrancas', 'Cobranças', 'Charges'],
    ['dados', 'Dados de cobrança', 'Billing details'],
    ['automatica', 'Cobrança automática', 'Automatic billing'],
  ] as const)('names %s in both locales', (tab, pt, en) => {
    const { unmount } = renderWithIntl(<BillingTabLabel tab={tab} dirty={false} />);
    expect(screen.getByText(pt)).toBeInTheDocument();
    unmount();

    renderWithIntl(<BillingTabLabel tab={tab} dirty={false} />, { locale: 'en' });
    expect(screen.getByText(en)).toBeInTheDocument();
  });

  it('has a hidden short label only for the two long names', () => {
    const shortOf = (tab: (typeof BILLING_TABS)[number]) => {
      const { container, unmount } = renderWithIntl(<BillingTabLabel tab={tab} dirty={false} />);
      const hidden = container.querySelector('[aria-hidden="true"]')?.textContent ?? null;
      unmount();
      return hidden;
    };

    expect(shortOf('dados')).toBe('Dados');
    expect(shortOf('automatica')).toBe('Automática');
    expect(shortOf('resumo')).toBeNull();
    expect(shortOf('cobrancas')).toBeNull();
  });

  it('shows the amber dot, and says why to a screen reader, only for a dirty tab', () => {
    const { rerender } = renderWithIntl(<BillingTabLabel tab="dados" dirty={false} />);
    expect(screen.queryByTestId('billing-tab-dirty-dot')).not.toBeInTheDocument();

    rerender(<BillingTabLabel tab="dados" dirty />);

    expect(screen.getByTestId('billing-tab-dirty-dot')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Alterações não salvas')).toHaveClass('sr-only');
  });
});
