// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { RecurringScheduleConflict } from '@ikaro/types';
import type { RecurringScheduleDraft } from '@/features/booking/model/recurring-schedule-form';
import { makeHotsiteService, renderWithIntl } from '@/test-utils';
import {
  NewRecurringScheduleResult,
  type NewScheduleResultOutcome,
} from './NewRecurringScheduleResult';

const SERVICE = makeHotsiteService({ name: 'Sala Aurora', durationMinutes: 120 });
const DRAFT: RecurringScheduleDraft = {
  serviceId: SERVICE.id,
  resourceIds: [],
  daysOfWeek: ['tuesday'],
  startTime: '10:00',
  startsOn: '2026-08-18',
  endsOn: '2026-11-10',
};

function renderResult(
  outcome: NewScheduleResultOutcome,
  props: Partial<React.ComponentProps<typeof NewRecurringScheduleResult>> = {},
  locale = 'pt-BR',
) {
  const onChangePattern = vi.fn();
  const onRetry = vi.fn();
  renderWithIntl(
    <NewRecurringScheduleResult
      outcome={outcome}
      service={SERVICE}
      draft={DRAFT}
      tenantSlug="lavacar-bh"
      retrying={false}
      onChangePattern={onChangePattern}
      onRetry={onRetry}
      {...props}
    />,
    { locale },
  );
  return { onChangePattern, onRetry };
}

const conflict = (
  occurrenceStart: string,
  reason: RecurringScheduleConflict['reason'],
): RecurringScheduleConflict => ({ occurrenceStart, reason });

describe('NewRecurringScheduleResult', () => {
  it('created: says how many reservations were made and links to the new schedule', () => {
    renderResult({
      kind: 'ACTIVE',
      schedule: { id: 's-1', status: 'ACTIVE', approvalHoldExpiresAt: null },
    });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Recorrência criada' }),
    ).toBeInTheDocument();
    // The result is the shared page-level success message (an <output>), not a hand-rolled box.
    expect(screen.getByTestId('new-schedule-created-message').tagName).toBe('OUTPUT');
    expect(
      screen.getByText(/Criamos as 13 reservas de 18\/08\/2026 a 10\/11\/2026/),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('new-schedule-view')[0]).toHaveAttribute(
      'href',
      '/lavacar-bh/my-account/recurring-schedules/s-1',
    );
  });

  it('conflict with bookings only: the "em conflito" list, each occurrence labelled', () => {
    renderResult({
      kind: 'CONFLICT',
      conflicts: [
        conflict('2026-08-25T13:00:00.000Z', 'OCCUPIED'),
        conflict('2026-09-22T13:00:00.000Z', 'OCCUPIED'),
      ],
    });

    expect(screen.getByText('Ocorrências em conflito')).toBeInTheDocument();
    expect(screen.getAllByText('Já reservado')).toHaveLength(2);
    expect(screen.getByText(/Sala Aurora já tem um compromisso conflitante/)).toBeInTheDocument();
  });

  it('conflict with closed days and working hours: the mixed list, one label per reason', () => {
    renderResult({
      kind: 'CONFLICT',
      conflicts: [
        conflict('2026-08-25T13:00:00.000Z', 'OCCUPIED'),
        conflict('2026-09-15T13:00:00.000Z', 'CLOSED'),
        conflict('2026-10-06T13:00:00.000Z', 'OUTSIDE_HOURS'),
      ],
    });

    expect(screen.getByText('Ocorrências afetadas')).toBeInTheDocument();
    const items = screen.getAllByTestId('conflict-item');
    expect(within(items[1]!).getByText('Fechado')).toBeInTheDocument();
    expect(within(items[2]!).getByText('Fora do horário')).toBeInTheDocument();
    expect(items[0]).toHaveTextContent('10:00–12:00');
  });

  it('conflict without a list: only the translated generic message, no list', () => {
    renderResult({ kind: 'CONFLICT', conflicts: [] });

    expect(screen.queryByTestId('conflict-list')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Este padrão recorrente não pode ser reservado em uma ou mais das suas datas.',
    );
  });

  it('conflict: "Alterar padrão" returns to the pattern', () => {
    const { onChangePattern } = renderResult({
      kind: 'CONFLICT',
      conflicts: [conflict('2026-08-25T13:00:00.000Z', 'OCCUPIED')],
    });

    fireEvent.click(screen.getAllByTestId('new-schedule-change-pattern')[0]!);

    expect(onChangePattern).toHaveBeenCalledTimes(1);
  });

  it('cap reached: says nothing was created and offers the pattern and the list', () => {
    const { onChangePattern } = renderResult({ kind: 'CAP_REACHED' });

    expect(screen.getByText('Limite de reservas recorrentes atingido')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Ver minhas recorrências' })[0]).toHaveAttribute(
      'href',
      '/lavacar-bh/my-account/recurring-schedules',
    );
    fireEvent.click(screen.getAllByTestId('new-schedule-change-pattern')[0]!);
    expect(onChangePattern).toHaveBeenCalledTimes(1);
  });

  it('failure: retries, and locks the retry while it is on its way', () => {
    const { onRetry } = renderResult({ kind: 'FAILURE' });
    fireEvent.click(screen.getAllByTestId('new-schedule-retry')[0]!);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('failure: the message sits under the retry button in the pane, not above the content', () => {
    renderResult({ kind: 'FAILURE' });

    const message = within(screen.getByTestId('action-pane-desktop')).getByRole('alert');
    expect(message).toBe(screen.getByTestId('new-schedule-failure-message'));
    expect(within(screen.getByTestId('new-schedule-failure')).getAllByRole('alert')).toHaveLength(
      2,
    );
  });

  it('conflict and cap: the message is the shared page-level alert, not a pane message', () => {
    renderResult({ kind: 'CAP_REACHED' });

    expect(screen.getByTestId('new-schedule-cap-message')).toHaveAttribute('role', 'alert');
    expect(within(screen.getByTestId('action-pane-desktop')).queryByRole('alert')).toBeNull();
  });

  it('failure: the retry button is disabled while retrying', () => {
    renderResult({ kind: 'FAILURE' }, { retrying: true });
    expect(screen.getAllByTestId('new-schedule-retry')[0]).toBeDisabled();
  });

  it.each([
    ['conflict', { kind: 'CONFLICT', conflicts: [] }],
    ['failure', { kind: 'FAILURE' }],
  ] as const)('%s: the way out to the list says "Voltar", never "Cancelar"', (_name, outcome) => {
    renderResult(outcome);

    expect(screen.getAllByRole('link', { name: 'Voltar' })[0]).toHaveAttribute(
      'href',
      '/lavacar-bh/my-account/recurring-schedules',
    );
    expect(screen.queryByRole('link', { name: 'Cancelar' })).not.toBeInTheDocument();
  });

  it('renders each state in English', () => {
    renderResult({ kind: 'CAP_REACHED' }, {}, 'en');
    expect(screen.getByText('Recurring reservation limit reached')).toBeInTheDocument();
  });
});

describe('NewRecurringScheduleResult — conflict aside note', () => {
  it('shows the "nenhuma reserva parcial" note in the page body, outside both action panes', () => {
    renderResult({ kind: 'CONFLICT', conflicts: [] });

    const note = screen.getByTestId('new-schedule-conflict-note');
    expect(note).toHaveTextContent(
      'Nenhuma reserva parcial foi criada. Ajuste o padrão ou o período para evitar as datas afetadas.',
    );
    expect(screen.getByTestId('action-pane-desktop')).not.toContainElement(note);
    expect(screen.getByTestId('action-pane-mobile')).not.toContainElement(note);
  });
});

describe('NewRecurringScheduleResult — the action pane holds no caption', () => {
  it.each([
    [
      'created',
      { kind: 'ACTIVE', schedule: { id: 's-1', status: 'ACTIVE', approvalHoldExpiresAt: null } },
    ],
    ['conflict', { kind: 'CONFLICT', conflicts: [] }],
    ['cap', { kind: 'CAP_REACHED' }],
    ['failure', { kind: 'FAILURE' }],
  ] as unknown as [string, NewScheduleResultOutcome][])(
    '%s: no aside caption in the desktop pane or the mobile bar',
    (_name, outcome) => {
      renderResult(outcome);

      for (const pane of ['action-pane-desktop', 'action-pane-mobile']) {
        const scoped = within(screen.getByTestId(pane));
        expect(scoped.queryByText(/Sua recorrência está ativa/)).not.toBeInTheDocument();
        expect(scoped.queryByText(/Nenhuma reserva parcial/)).not.toBeInTheDocument();
        expect(scoped.queryByText(/Nada foi criado\. Encerre/)).not.toBeInTheDocument();
        expect(scoped.queryByText(/O padrão que você montou foi mantido/)).not.toBeInTheDocument();
      }
    },
  );
});
