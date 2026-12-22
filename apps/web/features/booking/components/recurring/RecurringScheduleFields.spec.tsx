// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HotsiteServiceResponse } from '@ikaro/types';
import type {
  DraftIssue,
  PatternRefusal,
  RecurringScheduleDraft,
} from '@/features/booking/model/recurring-schedule-form';
import {
  choiceRequirement,
  hotsiteServiceBookingDefaults,
  makeHotsiteService,
  optionsEntryOf,
  renderWithIntl,
} from '@/test-utils';
import { useResourcePicks } from './NewRecurringScheduleResources';
import { RecurringScheduleFields } from './RecurringScheduleFields';
import { useRecurringFormFeedback } from './use-recurring-form-feedback';

const fetchServiceResourceOptions = vi.hoisted(() => vi.fn());
vi.mock('@/features/booking/api/public', () => ({ fetchServiceResourceOptions }));

const SERVICE = makeHotsiteService({
  name: 'Sala Aurora',
  durationMinutes: 120,
  bookingPolicy: {
    ...hotsiteServiceBookingDefaults.bookingPolicy,
    recurrenceEligible: true,
    recurringHorizonDays: 90,
  },
});

const RESOURCE_SERVICE = makeHotsiteService({
  name: 'Sala Aurora',
  durationMinutes: 120,
  resourceRequirements: [choiceRequirement('ROOM')],
  bookingPolicy: {
    ...hotsiteServiceBookingDefaults.bookingPolicy,
    recurrenceEligible: true,
    recurringHorizonDays: 90,
  },
});

const DRAFT: RecurringScheduleDraft = {
  serviceId: SERVICE.id,
  resourceIds: [],
  daysOfWeek: ['tuesday'],
  startTime: '10:00',
  startsOn: '2026-10-19',
  endsOn: '',
};

interface HarnessProps {
  readonly service?: HotsiteServiceResponse;
  readonly draft?: RecurringScheduleDraft;
  readonly issues?: readonly DraftIssue[];
  readonly refusal?: PatternRefusal | null;
  readonly onChange: (patch: Partial<RecurringScheduleDraft>) => void;
}

// What both shells do: read the picks once, own the feedback, hand both to the fields card. The
// "present" button stands for the shell's Revisar / Criar handler; the pane message is drawn inline.
function Harness({
  service = SERVICE,
  draft = DRAFT,
  issues = [],
  refusal = null,
  onChange,
}: HarnessProps): React.JSX.Element {
  const picks = useResourcePicks({ service, tenantSlug: 'lavacar-bh', draft, onChange });
  const form = useRecurringFormFeedback(service, draft);
  return (
    <>
      <button type="button" data-testid="present" onClick={() => form.present(issues, refusal)} />
      <button type="button" data-testid="clear" onClick={form.clear} />
      {form.feedback && (
        <div role="alert" data-testid={form.feedback.testId}>
          {form.feedback.title}
        </div>
      )}
      <RecurringScheduleFields
        services={[service]}
        service={service}
        draft={draft}
        onChange={onChange}
        form={form}
        picks={picks}
      />
    </>
  );
}

function renderFields(props: Partial<HarnessProps> = {}) {
  const onChange = vi.fn();
  renderWithIntl(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Harness onChange={onChange} {...props} />
    </QueryClientProvider>,
  );
  return onChange;
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchServiceResourceOptions.mockResolvedValue({ requirements: [] });
});

describe('RecurringScheduleFields', () => {
  it('shows the service, the read-only duration, the weekdays and the term hint', () => {
    renderFields();

    expect(screen.getByTestId('new-schedule-service')).toHaveTextContent('Sala Aurora — 2h');
    expect(screen.getByTestId('new-schedule-duration')).toHaveTextContent(
      '2h — definida pelo serviço',
    );
    expect(screen.getAllByTestId('new-schedule-weekday')).toHaveLength(7);
    expect(screen.getByTestId('new-schedule-term-hint')).toHaveTextContent('no máximo 90 dias');
  });

  it('reports a weekday toggle in week order', () => {
    const onChange = renderFields({ draft: { ...DRAFT, daysOfWeek: ['wednesday'] } });

    fireEvent.click(
      screen
        .getAllByTestId('new-schedule-weekday')
        .find((pill) => pill.dataset.value === 'monday')!,
    );

    expect(onChange).toHaveBeenCalledWith({ daysOfWeek: ['monday', 'wednesday'] });
  });

  it('hides every problem until the person has tried to continue, then names each one', () => {
    renderFields({
      draft: { ...DRAFT, daysOfWeek: [] },
      issues: ['WEEKDAY_REQUIRED', 'END_REQUIRED'],
    });
    expect(screen.queryByText('Escolha pelo menos um dia da semana.')).not.toBeInTheDocument();

    present();

    expect(screen.getByText('Escolha pelo menos um dia da semana.')).toBeInTheDocument();
    expect(screen.getByTestId('new-schedule-ends-on-error')).toHaveTextContent(
      'Escolha a data em que a recorrência termina.',
    );
    expect(screen.getByTestId('new-schedule-ends-on')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByTestId('new-schedule-weekday')[0]!.closest('fieldset')).toHaveAttribute(
      'data-invalid',
      'true',
    );
  });

  it('scrolls to and focuses the first invalid field, in page order', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    renderFields({
      draft: { ...DRAFT, daysOfWeek: [] },
      issues: ['END_REQUIRED', 'WEEKDAY_REQUIRED'],
    });

    present();

    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
    expect(document.activeElement).toBe(screen.getAllByTestId('new-schedule-weekday')[0]);
  });

  it('shows the server’s term refusal on the end date, with its limit', () => {
    renderFields({
      refusal: { kind: 'TERM_EXCEEDED', maxTermDays: 30, latestEndsOn: '2026-11-18' },
    });

    present();

    expect(screen.getByTestId('new-schedule-ends-on-error')).toHaveTextContent('30 dias');
    expect(screen.queryByTestId('new-schedule-notice')).not.toBeInTheDocument();
  });

  it('shows a booking-window or no-occurrence refusal as the pane message, on no field', () => {
    renderFields({ refusal: { kind: 'BOOKING_WINDOW', code: 'BOOKING_SCHEDULED_IN_PAST' } });

    present();

    expect(screen.getByTestId('new-schedule-notice')).toHaveTextContent(
      'O novo horário deve ser no futuro.',
    );
    expect(screen.queryByTestId('new-schedule-ends-on-error')).not.toBeInTheDocument();
  });

  it('marks the resource group that still has no pick', async () => {
    fetchServiceResourceOptions.mockResolvedValue({ requirements: [] });
    renderFields({
      service: RESOURCE_SERVICE,
      draft: { ...DRAFT, serviceId: RESOURCE_SERVICE.id, resourceIds: [] },
      issues: ['RESOURCE_REQUIRED'],
    });

    present();

    expect(await screen.findByText('Escolha um recurso.')).toBeInTheDocument();
  });

  it('marks only the same-type group that still has no pick, titled by its label', async () => {
    const kit = choiceRequirement('EQUIPMENT', 'Lighting kit');
    const camera = choiceRequirement('EQUIPMENT', 'Studio camera');
    const studio = makeHotsiteService({
      resourceRequirements: [kit, camera],
      bookingPolicy: {
        ...hotsiteServiceBookingDefaults.bookingPolicy,
        recurrenceEligible: true,
        recurringHorizonDays: 90,
      },
    });
    fetchServiceResourceOptions.mockResolvedValue({
      requirements: [
        optionsEntryOf(kit, [{ resourceId: 'kit-1', name: 'Softbox' }], studio.id),
        optionsEntryOf(camera, [{ resourceId: 'camera-1', name: 'Camera A' }], studio.id),
      ],
    });
    renderFields({
      service: studio,
      draft: { ...DRAFT, serviceId: studio.id, resourceIds: ['kit-1', null] },
      issues: ['RESOURCE_REQUIRED'],
    });
    await screen.findByRole('radio', { name: 'Camera A' });

    present();

    const [kitGroup, cameraGroup] = screen.getAllByTestId('new-schedule-resource');
    expect(within(kitGroup).queryByText('Escolha o equipamento')).not.toBeInTheDocument();
    expect(within(cameraGroup).getByText('Escolha o equipamento')).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Equipamento · Studio camera' })).toBeVisible();
  });

  it('shows no pane message when nothing was refused', () => {
    renderFields();

    present();

    expect(screen.queryByTestId('new-schedule-notice')).not.toBeInTheDocument();
  });

  it('drops the old hand-rolled notice box: the form-level refusal is no longer in the card', () => {
    renderFields({ refusal: { kind: 'BOOKING_WINDOW', code: 'BOOKING_SCHEDULED_IN_PAST' } });

    expect(screen.queryByTestId('new-schedule-notice')).not.toBeInTheDocument();
  });

  it('clears the messages once the person edits', () => {
    renderFields({ draft: { ...DRAFT, daysOfWeek: [] }, issues: ['WEEKDAY_REQUIRED'] });
    present();
    expect(screen.getByText('Escolha pelo menos um dia da semana.')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('clear'));

    expect(screen.queryByText('Escolha pelo menos um dia da semana.')).not.toBeInTheDocument();
  });
});

function present(): void {
  fireEvent.click(screen.getByTestId('present'));
}
