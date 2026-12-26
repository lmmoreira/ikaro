// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { renderWithIntl } from '@/test-utils';
import { makeOperatorAccount } from '../../../test/operator-test-data';
import { AccountRow } from './AccountRow';

// A test id is static; the part that varies sits in a data attribute (E2E-3).
const byData = (testId: string, attr: string, value: string): HTMLElement => {
  const found = screen.getAllByTestId(testId).find((el) => el.getAttribute(attr) === value);
  if (found === undefined) throw new Error(`no ${testId} with ${attr}=${value}`);
  return found;
};

const OWN = '0197b0a0-0000-7000-8000-000000000001';

function renderRow(account = makeOperatorAccount(), ownTenantId = OWN, locale = 'pt-BR') {
  return renderWithIntl(
    <ul>
      <AccountRow account={account} index={0} ownTenantId={ownTenantId} />
    </ul>,
    { locale },
  );
}

const inAuckland = ({ children }: { readonly children: React.ReactNode }) => (
  <FormattingContext.Provider
    value={{ locale: 'pt-BR', dateFormat: 'DD/MM/YYYY', timezone: 'Pacific/Auckland' } as never}
  >
    {children}
  </FormattingContext.Provider>
);

const actionIds = () =>
  screen.queryAllByTestId('account-action').map((el) => el.getAttribute('data-action'));

describe('AccountRow', () => {
  it('shows an active paid account with its last paid charge and the two cases it allows', () => {
    renderRow();

    const row = screen.getByTestId('account-row');
    expect(within(row).getByText(/Lavacar BeloAuto/)).toBeInTheDocument();
    expect(within(row).getByText('@lavacar-beloauto')).toBeInTheDocument();
    expect(within(row).getByTestId('account-status')).toHaveTextContent('Ativa');
    expect(
      within(row).getByText(/Última cobrança paga: R\$\s187,00 em 12\/12\/2026/),
    ).toBeInTheDocument();
    expect(actionIds()).toEqual(['suspend', 'exempt']);
  });

  it('links each case to its own page for that tenant', () => {
    renderRow();

    expect(byData('account-action', 'data-action', 'suspend')).toHaveAttribute(
      'href',
      '/dashboard/platform/accounts/0197b0a0-0000-7000-8000-0000000000a1/suspend',
    );
    expect(byData('account-action', 'data-action', 'exempt')).toHaveAttribute(
      'href',
      '/dashboard/platform/accounts/0197b0a0-0000-7000-8000-0000000000a1/exempt',
    );
  });

  it('says there is no charge yet for a trial that never paid', () => {
    renderRow(
      makeOperatorAccount({
        status: 'TRIALING',
        trialEndsAt: '2027-01-04T02:59:59.000Z',
        hasEverPaid: false,
        lastCharge: null,
      }),
    );

    expect(screen.getByTestId('account-status')).toHaveTextContent('Em teste');
    expect(screen.getByText('Teste termina em 03/01/2027')).toBeInTheDocument();
    expect(screen.getByText('Sem cobrança ainda')).toBeInTheDocument();
  });

  // The grace deadline is the end of a day in Brasília: an owner whose own zone is another reads the same day.
  it("reads the grace date in Brasília whatever the owner's own time zone is", () => {
    renderWithIntl(
      <ul>
        <AccountRow
          account={makeOperatorAccount({
            status: 'PAST_DUE',
            overdueDays: 9,
            graceUntil: '2026-12-24T02:59:59.000Z',
          })}
          index={0}
          ownTenantId={OWN}
        />
      </ul>,
      { locale: 'pt-BR', contextWrapper: inAuckland },
    );

    expect(screen.getByText(/carência até 23\/12\/2026/)).toBeInTheDocument();
  });

  it('offers the grace extension to a past-due account and names its days and grace date', () => {
    renderRow(
      makeOperatorAccount({
        status: 'PAST_DUE',
        overdueDays: 9,
        graceUntil: '2026-12-17T02:59:59.000Z',
        lastCharge: {
          id: 'c',
          kind: 'PERIOD',
          status: 'OVERDUE',
          amountMinor: 18700,
          currency: 'BRL',
          dueDate: '2026-12-02',
        },
      }),
    );

    expect(screen.getByText('Em atraso há 9 dias · carência até 16/12/2026')).toBeInTheDocument();
    expect(screen.getByText(/Cobrança de R\$\s187,00 vencida em 02\/12\/2026/)).toBeInTheDocument();
    expect(actionIds()).toEqual(['grace', 'suspend', 'exempt']);
  });

  it('offers only "Reativar" and the exemption for an operator suspension', () => {
    renderRow(
      makeOperatorAccount({
        status: 'SUSPENDED',
        suspensionReason: 'OPERATOR',
        suspendedAt: '2026-12-05T15:00:00.000Z',
      }),
    );

    expect(screen.getByText('Suspensa em 05/12/2026 · pelo Ikaro')).toBeInTheDocument();
    expect(actionIds()).toEqual(['unsuspend', 'exempt']);
  });

  it('offers no reactivation for a non-payment suspension and says only payment reactivates', () => {
    renderRow(
      makeOperatorAccount({
        status: 'SUSPENDED',
        suspensionReason: 'NON_PAYMENT',
        suspendedAt: '2026-11-28T15:00:00.000Z',
        openRecovery: {
          id: 'r',
          kind: 'RECOVERY',
          status: 'PENDING',
          amountMinor: 10700,
          currency: 'BRL',
          dueDate: '2026-12-10',
        },
      }),
    );

    expect(screen.getByText(/Só o pagamento reativa/)).toBeInTheDocument();
    expect(screen.getByText(/Cobrança de recuperação em aberto: R\$\s107,00/)).toBeInTheDocument();
    expect(actionIds()).toEqual(['exempt']);
  });

  it('offers only to remove the exemption of an exempt account', () => {
    renderRow(makeOperatorAccount({ exempt: true }));

    expect(screen.getByTestId('account-status')).toHaveTextContent('Isenta');
    expect(screen.getByText('Conta isenta')).toBeInTheDocument();
    expect(actionIds()).toEqual(['clearExempt']);
  });

  it('NEGATIVE: the platform’s own account offers no case at all', () => {
    renderRow(
      makeOperatorAccount({ tenantId: OWN, name: 'Ikaro', slug: 'ikaro', exempt: true }),
      OWN,
    );

    expect(screen.getByText('Ikaro (esta conta)', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Conta da plataforma · sem ações')).toBeInTheDocument();
    expect(screen.getByText('Sem ações')).toBeInTheDocument();
    expect(actionIds()).toEqual([]);
  });

  it('falls back to the slug, then the id, when the tenant row has no name', () => {
    renderRow(makeOperatorAccount({ name: null, slug: null }));

    expect(screen.getByText(/0197b0a0-0000-7000-8000-0000000000a1/)).toBeInTheDocument();
  });

  it('speaks English in the English locale', () => {
    renderRow(makeOperatorAccount(), OWN, 'en');

    expect(screen.getByTestId('account-status')).toHaveTextContent('Active');
    expect(byData('account-action', 'data-action', 'suspend')).toHaveTextContent('Suspend');
  });
});

const JOB = {
  id: 'job/1',
  status: 'IN_PROGRESS' as const,
  reason: 'OPERATOR_REQUEST',
  requestedAt: '2026-12-14T10:32:00.000Z',
  completedParticipants: 4,
  totalParticipants: 9,
  steps: [],
  stalled: false,
  providerIncomplete: false,
};
const suspended = (over = {}) =>
  makeOperatorAccount({
    status: 'SUSPENDED',
    suspensionReason: 'OPERATOR',
    suspendedAt: '2026-11-28T12:00:00.000Z',
    ...over,
  });

describe('AccountRow, deleting (UC-147)', () => {
  it('offers Excluir first, as a link to the delete page, when the backend says canDelete', () => {
    renderRow(suspended({ canDelete: true }));

    expect(actionIds()).toEqual(['delete', 'unsuspend', 'exempt']);
    expect(byData('account-action', 'data-action', 'delete')).toHaveAttribute(
      'href',
      '/dashboard/platform/accounts/0197b0a0-0000-7000-8000-0000000000a1/delete',
    );
    expect(screen.queryByTestId('account-delete-disabled')).toBeNull();
  });

  it.each([
    ['pt-BR', /Disponível em 16\/12\/2026/],
    ['en', /Available on/],
  ])('draws Excluir disabled with the date it opens (%s)', (locale, text) => {
    renderRow(suspended({ deleteAvailableAt: '2026-12-16T14:30:00.000Z' }), OWN, locale);

    expect(screen.getByTestId('account-delete-disabled')).toBeInTheDocument();
    expect(screen.getByTestId('account-delete-available')).toHaveTextContent(text);
    expect(actionIds()).not.toContain('delete');
  });

  it.each([
    ['active', makeOperatorAccount()],
    ['trialing', makeOperatorAccount({ status: 'TRIALING', hasEverPaid: false })],
    ['past due', makeOperatorAccount({ status: 'PAST_DUE', overdueDays: 3 })],
    ['exempt', makeOperatorAccount({ exempt: true })],
  ])('NEGATIVE: an %s account has Excluir disabled with no date and no link', (_label, account) => {
    renderRow(account);

    expect(screen.getByTestId('account-delete-disabled')).toBeInTheDocument();
    expect(screen.queryByTestId('account-delete-available')).toBeNull();
    expect(actionIds()).not.toContain('delete');
  });

  it("NEGATIVE: Ikaro's own account shows 'Sem ações' and no Excluir at all", () => {
    renderRow(makeOperatorAccount({ tenantId: OWN, canDelete: true }));

    expect(screen.getByText('Sem ações')).toBeInTheDocument();
    expect(screen.queryByTestId('account-delete-disabled')).toBeNull();
    expect(actionIds()).toEqual([]);
  });
});

describe('AccountRow, the purge job', () => {
  it('shows the running job with its n/9 and a link to its progress page, and no other action', () => {
    renderRow(suspended({ purgeJob: JOB }));

    expect(screen.getByTestId('account-purge-state')).toHaveTextContent('Excluindo… 4/9');
    expect(screen.getByTestId('account-view-progress')).toHaveAttribute(
      'href',
      '/dashboard/platform/accounts/0197b0a0-0000-7000-8000-0000000000a1/purge?job=job%2F1',
    );
    expect(actionIds()).toEqual([]);
    expect(screen.getByTestId('account-delete-disabled')).toBeInTheDocument();
  });

  it('NEGATIVE: the row has no retry, whatever the job state', () => {
    renderRow(suspended({ purgeJob: { ...JOB, status: 'FAILED', failedParticipant: 'BOOKING' } }));

    expect(screen.queryByText(/Tentar novamente/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names the failed participant, and shows an unknown one by its raw code', () => {
    const failed = { ...JOB, status: 'FAILED' as const };
    const { unmount } = renderRow(
      suspended({ purgeJob: { ...failed, failedParticipant: 'BOOKING' } }),
    );
    expect(screen.getByTestId('account-purge-state')).toHaveTextContent('Falhou em Reservas');
    unmount();

    renderRow(suspended({ purgeJob: { ...failed, failedParticipant: 'ANALYTICS' } }));
    expect(screen.getByTestId('account-purge-state')).toHaveTextContent('Falhou em ANALYTICS');
  });

  it('says there was no progress for a stalled job', () => {
    renderRow(suspended({ purgeJob: { ...JOB, stalled: true } }));

    expect(screen.getByTestId('account-purge-state')).toHaveTextContent('Sem progresso');
  });

  it('shows the provider warning only when the job flags it', () => {
    const { unmount } = renderRow(suspended({ purgeJob: JOB }));
    expect(screen.queryByTestId('account-provider-incomplete')).toBeNull();
    unmount();

    renderRow(suspended({ purgeJob: { ...JOB, providerIncomplete: true } }));
    expect(screen.getByTestId('account-provider-incomplete')).toHaveTextContent(
      'Provedor incompleto',
    );
  });
});
