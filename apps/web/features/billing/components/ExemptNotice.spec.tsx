// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { ExemptNotice } from './ExemptNotice';

describe('ExemptNotice', () => {
  it('says the account is exempt, in both locales', () => {
    const { unmount } = renderWithIntl(<ExemptNotice />);
    expect(screen.getByTestId('billing-exempt-notice')).toHaveTextContent(
      'Conta isenta de cobrança',
    );
    unmount();

    renderWithIntl(<ExemptNotice />, { locale: 'en' });
    expect(screen.getByTestId('billing-exempt-notice')).toHaveTextContent(
      'Account exempt from billing',
    );
  });

  it('offers no action', () => {
    renderWithIntl(<ExemptNotice />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
