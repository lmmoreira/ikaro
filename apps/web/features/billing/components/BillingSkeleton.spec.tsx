// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { BillingSkeleton } from './BillingSkeleton';

describe('BillingSkeleton', () => {
  it('is a busy, labelled area and not a live region', () => {
    renderWithIntl(<BillingSkeleton />);

    const skeleton = screen.getByTestId('billing-skeleton');
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
    expect(skeleton).toHaveAttribute('aria-label', 'Carregando assinatura');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('is labelled in English too', () => {
    renderWithIntl(<BillingSkeleton />, { locale: 'en' });

    expect(screen.getByTestId('billing-skeleton')).toHaveAttribute(
      'aria-label',
      'Loading subscription',
    );
  });
});
