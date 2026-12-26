// @vitest-environment jsdom
import { renderWithIntl } from '@/test-utils';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AvailabilityResponse } from '@ikaro/types';
import { fetchAvailability } from '@/features/platform/hotsite/api/schedule';
import { SlotPicker } from './SlotPicker';

// The fixtures use fixed 2026-06-15 slots; the picker hides a slot that has already started, so the
// clock is pinned to the morning of that day.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-15T08:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

vi.mock('@/features/platform/hotsite/api/schedule', () => ({
  fetchAvailabilitySummary: vi.fn(),
  fetchAvailability: vi.fn(),
}));

describe('SlotPicker', () => {
  afterEach(() => {
    vi.mocked(fetchAvailability).mockReset();
  });

  it('marks, without hiding, a slot inside the notice window the staff flow asks about', async () => {
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: true,
      slots: [
        {
          startsAt: '2026-06-15T09:00:00.000Z',
          appointmentEndsAt: '2026-06-15T09:30:00.000Z',
          endsAt: '2026-06-15T09:30:00.000Z',
        },
        {
          startsAt: '2026-06-15T15:00:00.000Z',
          appointmentEndsAt: '2026-06-15T15:30:00.000Z',
          endsAt: '2026-06-15T15:30:00.000Z',
        },
      ],
    });

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
        noticeMarkerHours={2}
        variant="dashboard"
      />,
    );

    const slots = await screen.findAllByTestId('time-slot');
    expect(slots).toHaveLength(2);
    expect(slots[0]!.querySelector('[data-testid="within-notice-dot"]')).not.toBeNull();
    expect(slots[1]!.querySelector('[data-testid="within-notice-dot"]')).toBeNull();
  });

  it('marks nothing by default, so the hotsite is unchanged', async () => {
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: true,
      slots: [
        {
          startsAt: '2026-06-15T09:00:00.000Z',
          appointmentEndsAt: '2026-06-15T09:30:00.000Z',
          endsAt: '2026-06-15T09:30:00.000Z',
        },
      ],
    });

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
      />,
    );

    await screen.findAllByTestId('time-slot');
    expect(screen.queryByTestId('within-notice-dot')).not.toBeInTheDocument();
  });

  it('shows a loading message while fetching', () => {
    vi.mocked(fetchAvailability).mockReturnValue(new Promise(() => {}));

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
      />,
    );

    expect(screen.getByText('Carregando horários...')).toBeInTheDocument();
  });

  it('renders slot buttons formatted as HH:mm–HH:mm', async () => {
    const availability: AvailabilityResponse = {
      date: '2026-06-15',
      available: true,
      slots: [
        {
          startsAt: '2026-06-15T12:00:00.000Z',
          appointmentEndsAt: '2026-06-15T13:00:00.000Z',
          endsAt: '2026-06-15T13:00:00.000Z',
        },
      ],
    };
    vi.mocked(fetchAvailability).mockResolvedValue(availability);

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
      />,
    );

    expect(await screen.findByText('09:00–10:00')).toBeInTheDocument();
  });

  describe.each([['hotsite' as const], ['dashboard' as const]])(
    'appointment end (%s variant)',
    (variant) => {
      it('labels the slot with appointmentEndsAt and never shows the buffer-inclusive end', async () => {
        // 50-minute service, 10-minute buffer: appointment 09:00–09:50, reserved through 10:00.
        vi.mocked(fetchAvailability).mockResolvedValue({
          date: '2026-06-15',
          available: true,
          slots: [
            {
              startsAt: '2026-06-15T12:00:00.000Z',
              appointmentEndsAt: '2026-06-15T12:50:00.000Z',
              endsAt: '2026-06-15T13:00:00.000Z',
            },
          ],
        });

        renderWithIntl(
          <SlotPicker
            slug="lavacar-beloauto"
            serviceIds={['svc-1']}
            date="2026-06-15"
            selectedSlot={null}
            onSelectSlot={vi.fn()}
            variant={variant}
          />,
        );

        expect(await screen.findByText('09:00–09:50')).toBeInTheDocument();
        expect(screen.queryByText(/10:00/)).not.toBeInTheDocument();
      });
    },
  );

  it('shows a pt-BR empty state when there are no slots', async () => {
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: false,
      slots: [],
    });

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
      />,
    );

    expect(await screen.findByText('Nenhum horário disponível')).toBeInTheDocument();
  });

  it('keeps the empty state off the tenant radius in the dashboard variant', async () => {
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: false,
      slots: [],
    });

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
        variant="dashboard"
      />,
    );

    const empty = (await screen.findByText('Nenhum horário disponível')).closest('output')!;
    expect(empty).not.toHaveAttribute('style');
    expect(empty).toHaveClass('rounded-xl');
  });

  it('calls onSelectSlot when a slot button is clicked', async () => {
    const user = userEvent.setup();
    const slot = {
      startsAt: '2026-06-15T12:00:00.000Z',
      appointmentEndsAt: '2026-06-15T12:50:00.000Z',
      endsAt: '2026-06-15T13:00:00.000Z',
    };
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: true,
      slots: [slot],
    });
    const onSelectSlot = vi.fn();

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={onSelectSlot}
      />,
    );

    await user.click(await screen.findByText('09:00–09:50'));

    expect(onSelectSlot).toHaveBeenCalledWith(slot);
  });

  it('marks the selected slot as pressed', async () => {
    const slot = {
      startsAt: '2026-06-15T12:00:00.000Z',
      appointmentEndsAt: '2026-06-15T12:50:00.000Z',
      endsAt: '2026-06-15T13:00:00.000Z',
    };
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: true,
      slots: [slot],
    });

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={slot}
        onSelectSlot={vi.fn()}
      />,
    );

    expect(await screen.findByText('09:00–09:50')).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the exact inline look of the hotsite slot buttons and empty state (the hotsite branch is untouched)', async () => {
    const slot = {
      startsAt: '2026-06-15T12:00:00.000Z',
      appointmentEndsAt: '2026-06-15T12:50:00.000Z',
      endsAt: '2026-06-15T13:00:00.000Z',
    };
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: true,
      slots: [slot],
    });

    const { unmount } = renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
      />,
    );

    const button = await screen.findByText('09:00–09:50');
    expect(button.getAttribute('style')).toBe('border-radius: var(--ba-radius);');
    expect(button.className).toContain(
      'border-[var(--ba-secondary,rgb(191,219,254))] bg-[var(--ba-secondary,rgb(239,246,255))] text-[var(--ba-primary,#1d4ed8)]',
    );
    unmount();

    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: false,
      slots: [],
    });
    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
      />,
    );
    const empty = (await screen.findByText('Nenhum horário disponível')).closest('output')!;
    expect(empty.getAttribute('style')).toBe('border-radius: var(--ba-radius);');
  });

  it('uses dashboard rounded button styling when requested', async () => {
    const slot = {
      startsAt: '2026-06-15T12:00:00.000Z',
      appointmentEndsAt: '2026-06-15T12:50:00.000Z',
      endsAt: '2026-06-15T13:00:00.000Z',
    };
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: true,
      slots: [slot],
    });

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={slot}
        onSelectSlot={vi.fn()}
        variant="dashboard"
      />,
    );

    const button = await screen.findByText('09:00–09:50');
    expect(button).toHaveClass('rounded-xl');
    expect(button).not.toHaveAttribute('style');
  });

  it('shows an error message with a retry button when the fetch fails', async () => {
    vi.mocked(fetchAvailability).mockRejectedValue(new Error('network error'));

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('Não foi possível carregar os horários para este dia.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
  });

  it('forwards the resource picks and the duration and re-fetches when a pick changes', async () => {
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: true,
      slots: [
        {
          startsAt: '2026-06-15T12:00:00.000Z',
          appointmentEndsAt: '2026-06-15T13:00:00.000Z',
          endsAt: '2026-06-15T13:00:00.000Z',
        },
      ],
    });
    const pick = (resourceId: string) => [
      { serviceId: 'svc-1', requirementId: 'req-1', resourceId },
    ];
    const element = (resourceId: string) => (
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
        resourceSelections={pick(resourceId)}
        durationMinutes={60}
      />
    );
    const { rerender } = renderWithIntl(element('r-1'));
    await screen.findByTestId('time-slot');

    expect(fetchAvailability).toHaveBeenCalledWith('lavacar-beloauto', '2026-06-15', ['svc-1'], {
      resourceSelections: pick('r-1'),
      durationMinutes: 60,
    });

    rerender(element('r-2'));

    await vi.waitFor(() => expect(fetchAvailability).toHaveBeenCalledTimes(2));
  });

  it('hides a slot that starts inside the minimum notice', async () => {
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: true,
      slots: [
        {
          startsAt: '2026-06-15T12:00:00.000Z',
          appointmentEndsAt: '2026-06-15T13:00:00.000Z',
          endsAt: '2026-06-15T13:00:00.000Z',
        },
        {
          startsAt: '2026-06-15T14:00:00.000Z',
          appointmentEndsAt: '2026-06-15T15:00:00.000Z',
          endsAt: '2026-06-15T15:00:00.000Z',
        },
      ],
    });

    // 08:00Z + 5h = 13:00Z: the 12:00Z slot is too soon, the 14:00Z one is not.
    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
        minBookingAdvanceHours={5}
      />,
    );

    expect(await screen.findByText('11:00–12:00')).toBeInTheDocument();
    expect(screen.queryByText('09:00–10:00')).not.toBeInTheDocument();
  });

  it('hides a slot that has already started', async () => {
    vi.mocked(fetchAvailability).mockResolvedValue({
      date: '2026-06-15',
      available: true,
      slots: [
        {
          startsAt: '2026-06-15T07:00:00.000Z',
          appointmentEndsAt: '2026-06-15T08:00:00.000Z',
          endsAt: '2026-06-15T08:00:00.000Z',
        },
        {
          startsAt: '2026-06-15T12:00:00.000Z',
          appointmentEndsAt: '2026-06-15T13:00:00.000Z',
          endsAt: '2026-06-15T13:00:00.000Z',
        },
      ],
    });

    renderWithIntl(
      <SlotPicker
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        date="2026-06-15"
        selectedSlot={null}
        onSelectSlot={vi.fn()}
      />,
    );

    expect(await screen.findByText('09:00–10:00')).toBeInTheDocument();
    expect(screen.queryByText('04:00–05:00')).not.toBeInTheDocument();
  });
});
