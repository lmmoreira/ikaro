// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { AutoBillingComingSoon } from './AutoBillingComingSoon';

describe('AutoBillingComingSoon', () => {
  it('says "Em breve" and offers no action', () => {
    renderWithIntl(<AutoBillingComingSoon />);

    expect(screen.getByTestId('billing-auto-soon')).toHaveTextContent('Em breve');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('says "Coming soon" in English', () => {
    renderWithIntl(<AutoBillingComingSoon />, { locale: 'en' });

    expect(screen.getByTestId('billing-auto-soon')).toHaveTextContent('Coming soon');
  });
});
