// @vitest-environment jsdom
import { renderWithIntl } from '@/test-utils';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DaySummary } from '@ikaro/types';
import { fetchAvailabilitySummary } from '@/features/platform/hotsite/api/schedule';
import { AvailabilityCarousel } from './AvailabilityCarousel';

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

function renderCarousel(overrides?: Partial<Parameters<typeof AvailabilityCarousel>[0]>) {
  return renderWithIntl(
    <AvailabilityCarousel
      slug="lavacar-beloauto"
      serviceIds={['svc-1']}
      selectedDate={null}
      onSelectDate={vi.fn()}
      carouselDays={14}
      maxBookingAdvanceDays={90}
      timezone="UTC"
      {...overrides}
    />,
  );
}

function getDayOption(date: string): HTMLElement {
  const all = screen.getAllByTestId('day-option');
  const found = all.find((el) => el.getAttribute('data-date') === date);
  if (!found) throw new Error(`day-option with data-date="${date}" not found`);
  return found;
}

describe('AvailabilityCarousel', () => {
  afterEach(() => {
    vi.mocked(fetchAvailabilitySummary).mockReset();
  });

  it('shows a loading message while fetching', () => {
    vi.mocked(fetchAvailabilitySummary).mockReturnValue(new Promise(() => {}));

    renderCarousel();

    expect(screen.getByText('Carregando disponibilidade...')).toBeInTheDocument();
  });

  it('renders day cards with weekday labels, marking the first as "Hoje"', async () => {
    const days: DaySummary[] = [
      { date: '2026-06-15', available: true, slotCount: 5 },
      { date: '2026-06-16', available: true, slotCount: 3 },
      { date: '2026-06-17', available: false, slotCount: 0 },
    ];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    renderCarousel();

    await screen.findAllByTestId('day-option');
    expect(getDayOption('2026-06-15')).toBeInTheDocument();
    expect(screen.getByText('Hoje')).toBeInTheDocument();
    expect(screen.getByText('ter.')).toBeInTheDocument();
  });

  it('disables day cards with available: false', async () => {
    const days: DaySummary[] = [
      { date: '2026-06-15', available: true, slotCount: 5 },
      { date: '2026-06-17', available: false, slotCount: 0 },
    ];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    renderCarousel();

    await screen.findAllByTestId('day-option');
    expect(getDayOption('2026-06-17')).toBeDisabled();
    expect(getDayOption('2026-06-15')).not.toBeDisabled();
  });

  it('calls onSelectDate when an available day card is clicked', async () => {
    const user = userEvent.setup();
    const days: DaySummary[] = [{ date: '2026-06-15', available: true, slotCount: 5 }];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);
    const onSelectDate = vi.fn();

    renderCarousel({ onSelectDate });

    await user.click(await screen.findAllByTestId('day-option').then((els) => els[0]));

    expect(onSelectDate).toHaveBeenCalledWith('2026-06-15');
  });

  it('highlights the selected day card', async () => {
    const days: DaySummary[] = [{ date: '2026-06-15', available: true, slotCount: 5 }];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    renderCarousel({ selectedDate: '2026-06-15' });

    await screen.findAllByTestId('day-option');
    expect(getDayOption('2026-06-15')).toHaveAttribute('aria-pressed', 'true');
  });

  it('uses dashboard rounded button styling when requested', async () => {
    const days: DaySummary[] = [{ date: '2026-06-15', available: true, slotCount: 5 }];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    renderCarousel({ selectedDate: '2026-06-15', variant: 'dashboard' });

    await screen.findAllByTestId('day-option');
    expect(getDayOption('2026-06-15')).toHaveClass('rounded-xl');
    expect(getDayOption('2026-06-15')).not.toHaveAttribute('style');
  });

  it('centers the day strip in the dashboard variant and leaves the hotsite strip start-aligned', async () => {
    const days: DaySummary[] = [{ date: '2026-06-15', available: true, slotCount: 5 }];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    const { unmount } = renderCarousel({ selectedDate: '2026-06-15', variant: 'dashboard' });
    await screen.findAllByTestId('day-option');
    expect(screen.getByTestId('day-strip')).toHaveClass('justify-center');
    unmount();

    renderCarousel({ selectedDate: '2026-06-15' });
    await screen.findAllByTestId('day-option');
    expect(screen.getByTestId('day-strip')).not.toHaveClass('justify-center');
  });

  it('never reads a tenant branding variable for the selected day in the dashboard variant', async () => {
    const days: DaySummary[] = [{ date: '2026-06-15', available: true, slotCount: 5 }];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    renderCarousel({ selectedDate: '2026-06-15', variant: 'dashboard' });

    await screen.findAllByTestId('day-option');
    const day = getDayOption('2026-06-15');
    expect(day).not.toHaveAttribute('style');
    expect(day.className).not.toContain('--ba-');
    expect(day).toHaveClass('bg-blue-600', 'border-blue-600', 'text-white');
  });

  it('keeps the exact inline look of every hotsite day pill (the hotsite branch is untouched)', async () => {
    const days: DaySummary[] = [
      { date: '2026-06-15', available: true, slotCount: 5 },
      { date: '2026-06-16', available: true, slotCount: 5 },
    ];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    renderCarousel({ selectedDate: '2026-06-15' });

    await screen.findAllByTestId('day-option');
    expect(getDayOption('2026-06-15').getAttribute('style')).toBe(
      'border-radius: var(--ba-radius); background-color: var(--ba-primary, #2563eb); border-color: var(--ba-primary, #2563eb); color: var(--ba-btn-text, #ffffff); box-shadow: 0 1px 2px rgba(37, 99, 235, 0.18);',
    );
    expect(getDayOption('2026-06-16').getAttribute('style')).toBe(
      'border-radius: var(--ba-radius); background-color: var(--ba-secondary, rgb(239 246 255)); border-color: var(--ba-secondary, rgb(191 219 254)); color: var(--ba-primary, #1d4ed8); box-shadow: none;',
    );
  });

  it('keeps the tenant primary colour for the selected day in the hotsite variant', async () => {
    const days: DaySummary[] = [{ date: '2026-06-15', available: true, slotCount: 5 }];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    renderCarousel({ selectedDate: '2026-06-15' });

    await screen.findAllByTestId('day-option');
    expect(getDayOption('2026-06-15').getAttribute('style')).toContain('--ba-primary');
  });

  describe('month markers', () => {
    const crossing: DaySummary[] = [
      { date: '2026-06-29', available: true, slotCount: 1 },
      { date: '2026-06-30', available: true, slotCount: 1 },
      { date: '2026-07-01', available: true, slotCount: 1 },
      { date: '2026-07-02', available: true, slotCount: 1 },
    ];

    it('opens the strip with a marker and adds one at each month boundary', async () => {
      vi.mocked(fetchAvailabilitySummary).mockResolvedValue(crossing);

      renderCarousel();

      await screen.findAllByTestId('day-option');
      const markers = screen.getAllByTestId('month-marker');
      expect(markers.map((marker) => marker.textContent)).toEqual(['jun.', 'jul.']);
    });

    it('shows a single marker for a strip inside one month', async () => {
      vi.mocked(fetchAvailabilitySummary).mockResolvedValue(crossing.slice(0, 2));

      renderCarousel();

      await screen.findAllByTestId('day-option');
      expect(screen.getAllByTestId('month-marker')).toHaveLength(1);
    });

    it('places each marker right before the first day of its month', async () => {
      vi.mocked(fetchAvailabilitySummary).mockResolvedValue(crossing);

      renderCarousel();

      await screen.findAllByTestId('day-option');
      const second = screen.getAllByTestId('month-marker')[1];
      expect(second.nextElementSibling).toBe(getDayOption('2026-07-01'));
    });

    it('carries the year only when it differs from the first day', async () => {
      vi.mocked(fetchAvailabilitySummary).mockResolvedValue([
        { date: '2026-12-31', available: true, slotCount: 1 },
        { date: '2027-01-01', available: true, slotCount: 1 },
      ]);

      renderCarousel();

      await screen.findAllByTestId('day-option');
      const [december, january] = screen.getAllByTestId('month-marker');
      expect(december.textContent).not.toMatch(/\d{4}/);
      expect(january.textContent).toMatch(/2027/);
    });

    it('hides the marker from assistive tech and keeps the month in each pill name', async () => {
      vi.mocked(fetchAvailabilitySummary).mockResolvedValue(crossing);

      renderCarousel();

      await screen.findAllByTestId('day-option');
      for (const marker of screen.getAllByTestId('month-marker')) {
        expect(marker).toHaveAttribute('aria-hidden', 'true');
      }
      expect(getDayOption('2026-06-29')).toHaveAccessibleName(/29.*jun\./);
      expect(getDayOption('2026-07-01')).toHaveAccessibleName(/1.*jul\./);
      // the visible text stays part of the name (label-in-name)
      expect(getDayOption('2026-06-29')).toHaveAccessibleName(/Hoje/);
      expect(getDayOption('2026-06-30')).toHaveAccessibleName(/ter\./);
    });

    it('styles the hotsite marker with existing tenant tokens only', async () => {
      vi.mocked(fetchAvailabilitySummary).mockResolvedValue(crossing);

      renderCarousel();

      await screen.findAllByTestId('day-option');
      const [first, second] = screen.getAllByTestId('month-marker');
      expect(first).toHaveClass('text-[var(--ba-text)]');
      expect(first).not.toHaveClass('border-l');
      expect(second).toHaveClass('border-l', 'border-[var(--ba-secondary)]');
    });

    it('styles the dashboard marker with Tailwind and no tenant branding variable', async () => {
      vi.mocked(fetchAvailabilitySummary).mockResolvedValue(crossing);

      renderCarousel({ variant: 'dashboard' });

      await screen.findAllByTestId('day-option');
      const [first, second] = screen.getAllByTestId('month-marker');
      expect(first).toHaveClass('text-gray-500');
      expect(second).toHaveClass('border-gray-200');
      for (const marker of [first, second]) {
        expect(marker.className).not.toContain('--ba-');
      }
    });

    it('leaves the hotsite pill styling unchanged by the markers', async () => {
      vi.mocked(fetchAvailabilitySummary).mockResolvedValue(crossing);

      renderCarousel({ selectedDate: '2026-06-30' });

      await screen.findAllByTestId('day-option');
      const unselected = getDayOption('2026-06-29').getAttribute('style') ?? '';
      expect(unselected).toContain('var(--ba-radius)');
      expect(unselected).toContain('--ba-secondary');
      expect(unselected).toContain('--ba-primary');
      expect(getDayOption('2026-06-30').getAttribute('style')).toContain('--ba-primary');
    });
  });

  it('shows an error message with a retry button when the fetch fails', async () => {
    vi.mocked(fetchAvailabilitySummary).mockRejectedValue(new Error('network error'));

    renderCarousel();

    expect(
      await screen.findByText('Não foi possível carregar a disponibilidade'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(fetchAvailabilitySummary).toHaveBeenCalledTimes(2);
  });

  it('scrolls the carousel when the navigation buttons are used', async () => {
    const scrollBy = vi.fn();
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([
      { date: '2026-06-15', available: true, slotCount: 5 },
      { date: '2026-06-16', available: true, slotCount: 3 },
    ]);

    const { container } = renderCarousel();

    await screen.findAllByTestId('day-option');
    const scrollContainer = container.querySelector('.overflow-x-auto');
    if (!scrollContainer) {
      throw new Error('scroll container not found');
    }
    Object.defineProperty(scrollContainer, 'scrollBy', {
      value: scrollBy,
      configurable: true,
    });

    await userEvent.click(screen.getByRole('button', { name: 'Dias anteriores' }));
    await userEvent.click(screen.getByRole('button', { name: 'Próximos dias' }));

    expect(scrollBy).toHaveBeenNthCalledWith(1, { left: -240, behavior: 'smooth' });
    expect(scrollBy).toHaveBeenNthCalledWith(2, { left: 240, behavior: 'smooth' });
  });

  it('shows a fully booked message when all days in the window are unavailable', async () => {
    const days: DaySummary[] = [
      { date: '2026-06-15', available: false, slotCount: 0 },
      { date: '2026-06-16', available: false, slotCount: 0 },
    ];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    renderCarousel({ carouselDays: 14 });

    expect(await screen.findByTestId('fully-booked-message')).toHaveTextContent(
      'Nenhum horário disponível nos próximos dias',
    );
    expect(
      within(screen.getByTestId('fully-booked-message')).getByRole('alert'),
    ).toBeInTheDocument();
    await screen.findAllByTestId('day-option');
    expect(getDayOption('2026-06-15')).toBeDisabled();
  });

  it.each([
    ['hotsite' as const, true],
    ['dashboard' as const, false],
  ])('draws the fully booked notice in the %s look', async (variant, branded) => {
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([
      { date: '2026-06-15', available: false, slotCount: 0 },
    ]);

    renderCarousel({ variant });

    const notice = within(await screen.findByTestId('fully-booked-message')).getByRole('alert');
    expect(notice.getAttribute('style')?.includes('--ba-radius') ?? false).toBe(branded);
    expect(notice.className.includes('bg-destructive-tint')).toBe(!branded);
  });

  it('shows the fully booked message regardless of carouselDays value', async () => {
    const days: DaySummary[] = [{ date: '2026-06-15', available: false, slotCount: 0 }];
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue(days);

    renderCarousel({ carouselDays: 30 });

    expect(await screen.findByTestId('fully-booked-message')).toHaveTextContent(
      'Nenhum horário disponível nos próximos dias',
    );
  });

  it('clamps the fetched window to maxBookingAdvanceDays when carouselDays is larger', async () => {
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([]);

    renderCarousel({ carouselDays: 90, maxBookingAdvanceDays: 14 });

    await vi.waitFor(() => {
      expect(fetchAvailabilitySummary).toHaveBeenCalled();
    });
    const [, from, to] = vi.mocked(fetchAvailabilitySummary).mock.calls[0];
    const dayCount =
      (new Date(to).getTime() - new Date(from).getTime()) / (24 * 60 * 60 * 1000) + 1;
    expect(dayCount).toBe(14);
  });

  it('uses carouselDays as the window when it is smaller than maxBookingAdvanceDays', async () => {
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([]);

    renderCarousel({ carouselDays: 7, maxBookingAdvanceDays: 90 });

    await vi.waitFor(() => {
      expect(fetchAvailabilitySummary).toHaveBeenCalled();
    });
    const [, from, to] = vi.mocked(fetchAvailabilitySummary).mock.calls[0];
    const dayCount =
      (new Date(to).getTime() - new Date(from).getTime()) / (24 * 60 * 60 * 1000) + 1;
    expect(dayCount).toBe(7);
  });

  it('forwards the resource picks and the duration to the summary query and re-fetches when they change', async () => {
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([
      { date: '2026-06-15', available: true, slotCount: 1 } satisfies DaySummary,
    ]);
    const pick = (resourceId: string) => [
      { serviceId: 'svc-1', requirementId: 'req-1', resourceId },
    ];
    const element = (resourceId: string) => (
      <AvailabilityCarousel
        slug="lavacar-beloauto"
        serviceIds={['svc-1']}
        selectedDate={null}
        onSelectDate={vi.fn()}
        carouselDays={14}
        maxBookingAdvanceDays={90}
        timezone="UTC"
        resourceSelections={pick(resourceId)}
        durationMinutes={90}
      />
    );
    const { rerender } = renderWithIntl(element('r-1'));
    await screen.findAllByTestId('day-option');

    expect(fetchAvailabilitySummary).toHaveBeenCalledWith(
      'lavacar-beloauto',
      expect.any(String),
      expect.any(String),
      ['svc-1'],
      { resourceSelections: pick('r-1'), durationMinutes: 90 },
    );

    rerender(element('r-2'));

    await vi.waitFor(() => expect(fetchAvailabilitySummary).toHaveBeenCalledTimes(2));
  });

  it('shows a day before the first one the minimum notice leaves as unavailable', async () => {
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([
      { date: '2026-06-15', available: true, slotCount: 5 },
      { date: '2026-06-16', available: true, slotCount: 3 },
    ]);

    // 08:00Z + 30h is 14:00Z on the 16th: the 15th can no longer hold a bookable slot.
    renderCarousel({ minBookingAdvanceHours: 30 });

    await screen.findAllByTestId('day-option');
    expect(getDayOption('2026-06-15')).toBeDisabled();
    expect(getDayOption('2026-06-16')).toBeEnabled();
  });

  it("requests the window from the tenant's calendar day, not the UTC day", async () => {
    vi.setSystemTime(new Date('2026-06-15T20:00:00.000Z'));
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([]);

    // 20:00Z is already 05:00 on the 16th in Tokyo.
    renderCarousel({ timezone: 'Asia/Tokyo', carouselDays: 3 });

    await vi.waitFor(() => {
      expect(fetchAvailabilitySummary).toHaveBeenCalled();
    });
    const [, from, to] = vi.mocked(fetchAvailabilitySummary).mock.calls[0];
    expect([from, to]).toEqual(['2026-06-16', '2026-06-18']);
  });
});
