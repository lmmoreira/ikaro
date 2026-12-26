// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BillingOperatorPurgeJobDto } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { PurgeStepList } from './PurgeStepList';

const at = '2026-12-14T10:40:00.000Z';
const job = (over: Partial<BillingOperatorPurgeJobDto> = {}): BillingOperatorPurgeJobDto => ({
  id: 'job-1',
  status: 'IN_PROGRESS',
  reason: 'OPERATOR_REQUEST',
  requestedAt: at,
  completedParticipants: 0,
  totalParticipants: 9,
  steps: [],
  stalled: false,
  providerIncomplete: false,
  ...over,
});
const steps = () => screen.getAllByTestId('purge-step');

describe('PurgeStepList', () => {
  it('draws the eight steps then the root step, labelled as the final one', () => {
    renderWithIntl(<PurgeStepList job={job()} />);

    expect(steps().map((el) => el.getAttribute('data-participant'))).toEqual([
      'BOOKING',
      'CUSTOMER',
      'STAFF',
      'LOYALTY',
      'NOTIFICATION',
      'BILLING',
      'STORAGE',
      'PROVIDER',
      'PLATFORM',
    ]);
    expect(
      within(steps().at(-1) as HTMLElement).getByText('Plataforma — etapa final'),
    ).toBeVisible();
  });

  it('marks what is recorded, what failed and what waits', () => {
    renderWithIntl(
      <PurgeStepList
        job={job({
          status: 'FAILED',
          steps: [{ participant: 'BOOKING', completedAt: at }],
          failedParticipant: 'CUSTOMER',
        })}
      />,
    );

    const states = Object.fromEntries(
      steps().map((el) => [el.getAttribute('data-participant'), el.getAttribute('data-state')]),
    );
    expect(states).toMatchObject({ BOOKING: 'done', CUSTOMER: 'failed', STAFF: 'pending' });
    expect(steps()[0]).toHaveTextContent('concluída');
    expect(steps()[1]).toHaveTextContent('falhou');
    expect(steps()[2]).toHaveTextContent('aguardando');
  });

  it('shows a participant this build does not know by its raw code, before the root step', () => {
    renderWithIntl(
      <PurgeStepList job={job({ steps: [{ participant: 'ANALYTICS', completedAt: at }] })} />,
    );

    expect(steps()).toHaveLength(10);
    expect(steps().at(-2)).toHaveTextContent('ANALYTICS');
    expect(steps().at(-1)).toHaveAttribute('data-participant', 'PLATFORM');
  });

  it('labels every step in English too', () => {
    renderWithIntl(<PurgeStepList job={job()} />, { locale: 'en' });

    expect(steps()[0]).toHaveTextContent('Bookings');
    expect(steps().at(-1)).toHaveTextContent('Platform — final step');
  });
});
