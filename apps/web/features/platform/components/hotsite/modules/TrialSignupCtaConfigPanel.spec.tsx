// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import enMessages from '@ikaro/i18n/locales/en/web.json';
import { renderWithIntl } from '@/test-utils';
import { TrialSignupCtaConfigPanel } from './TrialSignupCtaConfigPanel';

describe('TrialSignupCtaConfigPanel (the stub until M26-S34)', () => {
  it('says in Portuguese that the settings are not available yet, with no editable field', () => {
    renderWithIntl(<TrialSignupCtaConfigPanel />);

    const notice = screen.getByTestId('trial-signup-cta-unavailable');
    expect(notice).toHaveTextContent('Configuração disponível em breve');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says the same in English', () => {
    renderWithIntl(<TrialSignupCtaConfigPanel />, { locale: 'en', messages: enMessages });

    expect(screen.getByTestId('trial-signup-cta-unavailable')).toHaveTextContent(
      'Settings coming soon',
    );
  });
});
