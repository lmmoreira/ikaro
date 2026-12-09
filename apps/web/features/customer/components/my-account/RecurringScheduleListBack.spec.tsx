// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RecurringBookingScheduleListItem } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from '../customer-topbar-status-context';
import { RecurringScheduleList } from './RecurringScheduleList';

// The list's back to Agendamentos, with the real messages of each locale (the other list spec mocks
// next-intl and can only see the key).

const SCHEDULE: RecurringBookingScheduleListItem = {
  id: 'sched-1',
  customerId: 'c1',
  serviceId: 's1',
  serviceName: 'Sala Aurora',
  recurrence: {
    frequency: 'WEEKLY',
    daysOfWeek: ['tuesday'],
    startTime: '10:00',
    durationMinutes: 120,
  },
  startsOn: '2026-08-19',
  endsOn: '2026-11-11',
  status: 'ACTIVE',
  assignmentPolicy: 'FIXED_ASSIGNMENT',
  resourceIds: [],
  approvalHoldExpiresAt: null,
};

function BackProbe(): React.JSX.Element {
  const status = useCustomerTopbarStatus();
  return (
    <p data-testid="back">
      {status?.backHrefOverride ?? 'none'}|{status?.backLabelOverride ?? 'none'}
    </p>
  );
}

describe('RecurringScheduleList back to Agendamentos', () => {
  it.each([
    ['pt-BR', 'with schedules', [SCHEDULE], 'Agendamentos'],
    ['pt-BR', 'empty', [], 'Agendamentos'],
    ['en', 'with schedules', [SCHEDULE], 'Bookings'],
    ['en', 'empty', [], 'Bookings'],
  ])('in %s, %s', (locale, _state, schedules, label) => {
    renderWithIntl(
      <CustomerTopbarStatusProvider>
        <BackProbe />
        <RecurringScheduleList tenantSlug="lavacar" schedules={schedules} />
      </CustomerTopbarStatusProvider>,
      { locale },
    );

    expect(screen.getByTestId('back')).toHaveTextContent(`/lavacar/my-account/bookings|${label}`);
  });
});
