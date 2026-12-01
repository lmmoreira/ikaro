// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import BillingLoading from './loading';

describe('BillingLoading', () => {
  it('draws the page skeleton, labelled in the tenant language', () => {
    renderWithIntl(<BillingLoading />);

    expect(screen.getByTestId('billing-skeleton')).toHaveAttribute(
      'aria-label',
      'Carregando assinatura',
    );
  });
});
