// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { axe } from 'jest-axe';
import { describe, expect, it } from 'vitest';
import type { DeleteRefusal as Kind } from '../../../model/account-actions';
import { renderWithIntl } from '@/test-utils';
import { makeOperatorAccount } from '../../../test/operator-test-data';
import { DeleteRefusal } from './DeleteRefusal';

const JOB = {
  id: 'job-1',
  status: 'IN_PROGRESS' as const,
  reason: 'OPERATOR_REQUEST',
  requestedAt: '2026-12-14T10:32:00.000Z',
  completedParticipants: 1,
  totalParticipants: 9,
  steps: [],
  stalled: false,
  providerIncomplete: false,
};

describe('DeleteRefusal', () => {
  it.each([
    ['OWN', /não pode ser excluída/],
    ['IN_PROGRESS', /já foi pedida/],
    ['EXEMPT', /Remova a isenção/],
    ['NOT_SUSPENDED', /Suspenda a conta/],
    ['TOO_SOON', /Disponível para exclusão em 16\/12\/2026/],
    ['UNAVAILABLE', /não disponível/],
  ] as [Kind, RegExp][])('says why for %s', (refusal, title) => {
    renderWithIntl(
      <DeleteRefusal
        refusal={refusal}
        account={makeOperatorAccount({
          deleteAvailableAt: '2026-12-16T14:30:00.000Z',
          purgeJob: refusal === 'IN_PROGRESS' ? JOB : null,
        })}
      />,
    );

    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByTestId('delete-refusal')).toHaveAttribute('data-refusal', refusal);
  });

  it('offers only Voltar, back to the list, and no confirm', () => {
    renderWithIntl(<DeleteRefusal refusal="EXEMPT" account={makeOperatorAccount()} />);

    expect(screen.getByTestId('delete-refusal-back')).toHaveAttribute(
      'href',
      '/dashboard/platform/accounts',
    );
    expect(screen.queryByTestId('delete-confirm')).toBeNull();
    expect(screen.queryByTestId('delete-refusal-progress')).toBeNull();
  });

  it('offers the progress of the job that already runs, by its id', () => {
    renderWithIntl(
      <DeleteRefusal refusal="IN_PROGRESS" account={makeOperatorAccount({ purgeJob: JOB })} />,
    );

    expect(screen.getByTestId('delete-refusal-progress')).toHaveAttribute(
      'href',
      '/dashboard/platform/accounts/0197b0a0-0000-7000-8000-0000000000a1/purge?job=job-1',
    );
  });

  it('renders in English and has no accessibility violations', async () => {
    const { container } = renderWithIntl(
      <DeleteRefusal refusal="OWN" account={makeOperatorAccount()} />,
      { locale: 'en' },
    );

    expect(screen.getByText('This account cannot be deleted')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
