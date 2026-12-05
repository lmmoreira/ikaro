// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { createBillingFormatters } from '../model/billing-format';
import { PlanRemovalBlockedNotice } from './PlanRemovalBlockedNotice';

const f = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});

describe('PlanRemovalBlockedNotice', () => {
  it('names the counts and the day from the refusal, and what blocks the removal', () => {
    renderWithIntl(
      <PlanRemovalBlockedNotice
        f={f}
        message="Este recurso não pode ser removido: há 3 agendamento(s) e 1 recorrência(s) a partir de 10/11/2026."
        blockers={[
          { category: 'BOOKING', id: 'b-1', date: '2026-11-12' },
          { category: 'RECURRING_SCHEDULE', id: 'r-1', date: '2026-12-01' },
        ]}
      />,
    );

    const notice = screen.getByTestId('billing-plan-in-use');
    expect(notice).toHaveTextContent('Este recurso não pode ser removido');
    expect(notice).toHaveTextContent('3 agendamento(s) e 1 recorrência(s) a partir de 10/11/2026');
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Agendamento até 12/11/2026',
      'Recorrência até 01/12/2026',
    ]);
  });

  it('draws no list when the refusal carries no blockers', () => {
    renderWithIntl(<PlanRemovalBlockedNotice f={f} message="x" blockers={[]} />);

    expect(screen.queryByTestId('billing-plan-in-use-blockers')).toBeNull();
  });

  it('carries no live-region role: the pane message is the one announced', () => {
    renderWithIntl(<PlanRemovalBlockedNotice f={f} message="x" blockers={[]} />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
