// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from '../customer-topbar-status-context';
import { AvailabilityAlertList } from './AvailabilityAlertList';
import { makeAlert } from './availability-alert.fixture';

// The list's back to Agendamentos, with the real messages of each locale (the other list spec mocks
// next-intl and can only see the key).

function BackProbe(): React.JSX.Element {
  const status = useCustomerTopbarStatus();
  return (
    <p data-testid="back">
      {status?.backHrefOverride ?? 'none'}|{status?.backLabelOverride ?? 'none'}
    </p>
  );
}

describe('AvailabilityAlertList back to Agendamentos', () => {
  it.each([
    ['pt-BR', 'with alerts', [makeAlert({ id: 'a', status: 'ACTIVE' })], 'Agendamentos'],
    ['pt-BR', 'empty', [], 'Agendamentos'],
    ['en', 'with alerts', [makeAlert({ id: 'a', status: 'ACTIVE' })], 'Bookings'],
    ['en', 'empty', [], 'Bookings'],
  ])('in %s, %s', (locale, _state, alerts, label) => {
    renderWithIntl(
      <CustomerTopbarStatusProvider>
        <BackProbe />
        <AvailabilityAlertList tenantSlug="vitta" alerts={alerts} />
      </CustomerTopbarStatusProvider>,
      { locale },
    );

    expect(screen.getByTestId('back')).toHaveTextContent(`/vitta/my-account/bookings|${label}`);
  });
});
