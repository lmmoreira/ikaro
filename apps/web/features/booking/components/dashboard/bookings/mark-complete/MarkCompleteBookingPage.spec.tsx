// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { registeredTopbarBack, renderWithIntl } from '@/test-utils';
import type { StaffBookingDetailResponse } from '@ikaro/types';
import { createAttachmentSignedUrl } from '@/features/booking/api/public';
import { getBooking } from '@/features/booking/api/booking';
import { BOOKING_TOPBAR_BADGE_CASES } from '../topbar-badge.fixture';
import { expectTopbarBadge } from '@/shells/dashboard/components/topbar-status-badge.fixture';
import { MarkCompleteBookingPage } from './MarkCompleteBookingPage';

const setOnBackOverride = vi.fn();
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    onClick,
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  }) => (
    <a href={href} onClick={onClick}>
      {children}
    </a>
  ),
}));

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const completeBookingMutateAsync = vi.hoisted(() => vi.fn());
const badgeSlot = vi.hoisted(() => document.createElement('div'));
let fetchSpy: ReturnType<typeof vi.spyOn> | null = null;

vi.mock('@/features/booking/hooks/useBookingMutations', () => ({
  useCompleteBooking: () => ({ mutateAsync: completeBookingMutateAsync, isPending: false }),
}));

vi.mock('@/features/booking/api/public', () => ({
  createAttachmentSignedUrl: vi.fn(),
}));

vi.mock('@/features/booking/api/booking', () => ({
  getBooking: vi.fn(),
}));

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({
    badgeSlot,
    setOnBackOverride,
  }),
}));

function makeBooking(): StaffBookingDetailResponse {
  return {
    notes: null,
    adminNotes: null,
    createdAt: '2026-06-14T09:12:00.000Z',
    createdByName: null,
    resources: [],
    itinerary: [],
    participantCount: null,
    attendees: [],
    intake: null,
    recurringScheduleId: null,
    cancellation: null,
    rejection: null,
    hasOpenException: false,
    bookingId: 'b-1',
    status: 'APPROVED',
    scheduledAt: '2026-06-16T10:00:00.000Z',
    type: 'CUSTOMER',
    contactName: 'João Silva',
    contactEmail: 'joao@example.com',
    contactPhone: '+5531999999999',
    contactAddress: null,
    pickupAddress: null,
    customerId: 'c-1',
    loyaltyBalance: 240,
    lines: [
      {
        lineId: 'l-1',
        serviceId: 'svc-1',
        serviceName: 'Lavagem Simples',
        priceAtBooking: { amount: 60, currency: 'BRL' },
        durationMinsAtBooking: 30,
        pointsValueAtBooking: 5,
        requiresPickupAddressAtBooking: false,
        actualPriceCharged: null,
      },
      {
        lineId: 'l-2',
        serviceId: 'svc-2',
        serviceName: 'Cera',
        priceAtBooking: { amount: 40, currency: 'BRL' },
        durationMinsAtBooking: 20,
        pointsValueAtBooking: 3,
        requiresPickupAddressAtBooking: false,
        actualPriceCharged: null,
      },
    ],
    totalPrice: { amount: 100, currency: 'BRL' },
    totalActualPrice: null,
    discountPointsUsed: null,
    discountAmount: null,
    totalDurationMins: 50,
    beforeServicePhotoUrls: ['https://cdn.example.com/before.jpg'],
    afterServicePhotoUrls: [],
    beforeServicePhotoPaths: ['tenants/tenant-1/bookings/b-1/before.jpg'],
    afterServicePhotoPaths: [],
    infoRequestMessage: null,
    infoResponseMessage: null,
    approvedAt: null,
    approvedBy: null,
    completedAt: null,
    rejectionReason: null,
    statusHistory: [],
  };
}

beforeEach(() => {
  completeBookingMutateAsync.mockReset();
  badgeSlot.replaceChildren();
  vi.mocked(createAttachmentSignedUrl).mockReset();
  vi.mocked(getBooking).mockReset();
  fetchSpy?.mockRestore();
  fetchSpy = null;
});

describe('MarkCompleteBookingPage', () => {
  it.each(BOOKING_TOPBAR_BADGE_CASES)(
    'shows a %s booking in the topbar as its label and tone (%s)',
    (status, locale, label, tone) => {
      renderWithIntl(
        <MarkCompleteBookingPage
          booking={{ ...makeBooking(), status }}
          tenantSlug="lavacar-beloauto"
          backHref="/dashboard/bookings"
          agendaHref="/dashboard/bookings"
          pointsPerCurrencyUnit={10}
        />,
        { locale },
      );

      expectTopbarBadge(badgeSlot, label, tone);
    },
  );

  it('clears the topbar badge when it unmounts', () => {
    const { unmount } = renderWithIntl(
      <MarkCompleteBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-beloauto"
        backHref="/dashboard/bookings"
        agendaHref="/dashboard/bookings"
        pointsPerCurrencyUnit={10}
      />,
    );

    unmount();

    expect(badgeSlot).toBeEmptyDOMElement();
  });

  it('submits the charged amounts and shows the success state', async () => {
    const user = userEvent.setup();
    completeBookingMutateAsync.mockResolvedValue(undefined);
    vi.mocked(getBooking).mockResolvedValue({
      ...makeBooking(),
      loyaltyBalance: 248,
      afterServicePhotoUrls: ['https://cdn.example.com/after.jpg'],
    });

    renderWithIntl(
      <MarkCompleteBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-beloauto"
        backHref="/dashboard/bookings"
        agendaHref="/dashboard/bookings"
        pointsPerCurrencyUnit={10}
      />,
    );

    expect(badgeSlot).toHaveTextContent('Aprovado');
    await user.clear(screen.getAllByRole('spinbutton')[1]);
    await user.type(screen.getAllByRole('spinbutton')[1], '70');
    await user.click(screen.getAllByRole('button', { name: 'Confirmar conclusão' })[0]);
    expect(completeBookingMutateAsync).toHaveBeenCalledWith({
      id: 'b-1',
      body: {
        lines: [
          { lineId: 'l-1', actualPriceCharged: 70 },
          { lineId: 'l-2', actualPriceCharged: 40 },
        ],
      },
    });
    expect(await screen.findByText('Serviço concluído')).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: 'Voltar' })
        .every((link) => link.getAttribute('href') === '/dashboard/bookings'),
    ).toBe(true);
    expect(await screen.findByRole('img', { name: 'Foto antes do serviço 1' })).toHaveAttribute(
      'src',
      'https://cdn.example.com/before.jpg',
    );
    expect(badgeSlot).toHaveTextContent('Concluído');
  });

  it('blocks empty charged amounts before submitting', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <MarkCompleteBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-beloauto"
        backHref="/dashboard/bookings"
        agendaHref="/dashboard/bookings"
        pointsPerCurrencyUnit={10}
      />,
    );

    await user.clear(screen.getAllByRole('spinbutton')[1]);
    await user.click(screen.getAllByRole('button', { name: 'Confirmar conclusão' })[0]);

    // TD57-S12: the failure reports under the buttons of the action pane, never at the top.
    expect(await screen.findByTestId('mark-complete-error')).toHaveTextContent(
      'Informe um valor válido para cada serviço.',
    );
    expect(screen.getByTestId('mark-complete-error')).toHaveAttribute('role', 'alert');
    expect(completeBookingMutateAsync).not.toHaveBeenCalled();
  });

  it('uploads after-service photos and includes them in the completion payload', async () => {
    const user = userEvent.setup();
    completeBookingMutateAsync.mockResolvedValue(undefined);
    vi.mocked(getBooking).mockResolvedValue({
      ...makeBooking(),
      loyaltyBalance: 248,
      afterServicePhotoUrls: ['https://cdn.example.com/after.jpg'],
    });
    vi.mocked(createAttachmentSignedUrl).mockResolvedValue({
      signedUrl: 'https://storage.example.com/upload?sig=abc',
      filePath: 'tenants/tenant-1/bookings/b-1/after/photo.jpg',
      expiresAt: '2026-06-15T12:00:00.000Z',
      requiredHeaders: { 'Content-Type': 'image/jpeg' },
    });
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));

    renderWithIntl(
      <MarkCompleteBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-beloauto"
        backHref="/dashboard/bookings"
        agendaHref="/dashboard/bookings"
        pointsPerCurrencyUnit={10}
      />,
    );

    await user.upload(
      screen.getByLabelText('Depois do serviço'),
      new File(['fake-image-content'], 'photo.jpg', { type: 'image/jpeg' }),
    );

    expect(await screen.findByText('Enviada')).toBeInTheDocument();
    expect(createAttachmentSignedUrl).toHaveBeenCalledWith(
      'lavacar-beloauto',
      'photo.jpg',
      'image/jpeg',
    );

    await user.click(screen.getAllByRole('button', { name: 'Confirmar conclusão' })[0]);

    expect(completeBookingMutateAsync).toHaveBeenCalledWith({
      id: 'b-1',
      body: {
        lines: [
          { lineId: 'l-1', actualPriceCharged: 60 },
          { lineId: 'l-2', actualPriceCharged: 40 },
        ],
        afterServicePhotoUrls: ['tenants/tenant-1/bookings/b-1/after/photo.jpg'],
      },
    });
    expect(await screen.findByRole('img', { name: 'Foto depois do serviço 1' })).toHaveAttribute(
      'src',
      'https://cdn.example.com/after.jpg',
    );
    expect(await screen.findByRole('img', { name: 'Foto antes do serviço 1' })).toHaveAttribute(
      'src',
      'https://cdn.example.com/before.jpg',
    );
  });

  it('keeps the desktop action panel hidden on small screens', async () => {
    const { container } = renderWithIntl(
      <MarkCompleteBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-beloauto"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/bookings/b-1"
        pointsPerCurrencyUnit={10}
      />,
    );

    expect(screen.queryByText('Ações')).not.toBeInTheDocument();
    expect(screen.getByTestId('action-pane-desktop').closest('aside')).toHaveClass('hidden');

    const mobileFooter = container.querySelector('.fixed.inset-x-0.bottom-0');
    expect(mobileFooter).toBe(screen.getByTestId('action-pane-mobile'));
  });

  it('shows the loyalty panel before pricing and sends discountByPoints when using all points', async () => {
    const user = userEvent.setup();
    completeBookingMutateAsync.mockResolvedValue(undefined);
    vi.mocked(getBooking).mockResolvedValue({
      ...makeBooking(),
      loyaltyBalance: 248,
      afterServicePhotoUrls: ['https://cdn.example.com/after.jpg'],
    });

    renderWithIntl(
      <MarkCompleteBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-beloauto"
        backHref="/dashboard/bookings"
        agendaHref="/dashboard/bookings"
        pointsPerCurrencyUnit={10}
      />,
    );

    const loyaltySection = screen.getByText('Fidelidade do cliente').closest('section');
    const pricingSection = screen.getByText('Valores cobrados').closest('section');

    expect(loyaltySection).not.toBeNull();
    expect(pricingSection).not.toBeNull();
    const loyaltyBeforePricing =
      (loyaltySection!.compareDocumentPosition(pricingSection!) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
      0;
    expect(loyaltyBeforePricing).toBe(true);

    expect(screen.getByText('Saldo atual: 240 pontos disponíveis')).toBeInTheDocument();
    expect(screen.getByText('10 pts = R$ 1,00 · Valor máximo: R$ 24,00')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Usar todos' }));
    expect(screen.getByRole('spinbutton', { name: 'Pontos a usar' })).toHaveValue(240);
    expect(screen.getAllByText('Desconto fidelidade: -R$ 24,00')).toHaveLength(2);
    expect(screen.getByText('Total cobrado: R$ 76,00')).toBeInTheDocument();
    expect(screen.getByText('Cliente ganhará 8 pontos')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Foto antes do serviço 1' })).toHaveAttribute(
      'src',
      'https://cdn.example.com/before.jpg',
    );

    await user.click(screen.getAllByRole('button', { name: 'Confirmar conclusão' })[0]);

    expect(completeBookingMutateAsync).toHaveBeenCalledWith({
      id: 'b-1',
      body: {
        lines: [
          { lineId: 'l-1', actualPriceCharged: 60 },
          { lineId: 'l-2', actualPriceCharged: 40 },
        ],
        discountByPoints: {
          pointsUsed: 240,
          amountDeducted: 24,
        },
      },
    });
    expect(await screen.findByText('★ 8 pontos ativos')).toBeInTheDocument();
    expect(await screen.findByTestId('complete-loyalty-discount-applied')).toHaveTextContent(
      'Desconto fidelidade: -R$ 24,00',
    );
  });
});

describe('MarkCompleteBookingPage unsaved-changes guard', () => {
  function renderPage() {
    return renderWithIntl(
      <MarkCompleteBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-beloauto"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/bookings"
        pointsPerCurrencyUnit={10}
      />,
    );
  }

  function clickCancelar(index = 0) {
    return userEvent.click(screen.getAllByRole('link', { name: 'Cancelar' })[index]!);
  }

  it('sends Cancelar to the booking it was opened from', () => {
    renderPage();

    for (const link of screen.getAllByRole('link', { name: 'Cancelar' })) {
      expect(link).toHaveAttribute('href', '/dashboard/bookings/b-1');
    }
  });

  it('leaves at once when nothing was entered', async () => {
    renderPage();

    await clickCancelar();

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });

  it('asks after a line price is changed, and not after it is put back', async () => {
    renderPage();
    const price = screen.getAllByRole('spinbutton')[1]!;

    await userEvent.clear(price);
    await userEvent.type(price, '70');
    await clickCancelar();
    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));

    await userEvent.clear(price);
    await userEvent.type(price, '60');
    await clickCancelar();
    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });

  it('asks after loyalty points are applied', async () => {
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Usar todos' }));
    await clickCancelar(1);

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('asks after a note is typed and keeps it on "Continuar editando"', async () => {
    renderPage();

    await userEvent.type(screen.getByLabelText('Notas (opcional)'), 'Sem riscos');
    await clickCancelar();
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));

    expect(screen.getByLabelText('Notas (opcional)')).toHaveValue('Sem riscos');
  });

  it('keeps the guard after a failed completion', async () => {
    completeBookingMutateAsync.mockRejectedValue(new Error('boom'));
    renderPage();

    await userEvent.type(screen.getByLabelText('Notas (opcional)'), 'Sem riscos');
    await userEvent.click(screen.getAllByRole('button', { name: 'Confirmar conclusão' })[0]!);
    await screen.findByTestId('mark-complete-error');
    await clickCancelar();

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('stops guarding once the result is shown in place', async () => {
    completeBookingMutateAsync.mockResolvedValue(undefined);
    vi.mocked(getBooking).mockResolvedValue(makeBooking());
    renderPage();

    await userEvent.type(screen.getByLabelText('Notas (opcional)'), 'Sem riscos');
    await userEvent.click(screen.getAllByRole('button', { name: 'Confirmar conclusão' })[0]!);
    await screen.findByText('Serviço concluído');

    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
    expect(
      screen
        .getAllByRole('link', { name: 'Voltar' })
        .every((link) => link.getAttribute('href') === '/dashboard/bookings'),
    ).toBe(true);
  });

  it('asks while a chosen photo is still uploading, even on an otherwise untouched form', async () => {
    const user = userEvent.setup();
    vi.mocked(createAttachmentSignedUrl).mockReturnValue(new Promise(() => undefined));
    renderPage();

    await user.upload(
      screen.getByLabelText('Depois do serviço'),
      new File(['fake-image-content'], 'photo.jpg', { type: 'image/jpeg' }),
    );
    await clickCancelar();

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('shows the result and stops guarding when only the refresh after a completed booking fails', async () => {
    completeBookingMutateAsync.mockResolvedValue(undefined);
    vi.mocked(getBooking).mockRejectedValue(new Error('refresh failed'));
    renderPage();

    await userEvent.type(screen.getByLabelText('Notas (opcional)'), 'Sem riscos');
    await userEvent.click(screen.getAllByRole('button', { name: 'Confirmar conclusão' })[0]!);
    await screen.findByText('Serviço concluído');

    expect(screen.queryByTestId('mark-complete-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('mark-complete-refresh-error')).toBeInTheDocument();
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
  });

  it('asks through the topbar back after an edit and does not leave', async () => {
    router.push.mockClear();
    renderPage();

    await userEvent.type(screen.getByLabelText('Notas (opcional)'), 'Sem riscos');
    act(() => registeredTopbarBack(setOnBackOverride)());

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('leaves through the topbar back at once when nothing was edited', () => {
    router.push.mockClear();
    renderPage();

    act(() => registeredTopbarBack(setOnBackOverride)());

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(router.push).toHaveBeenCalledWith('/dashboard/bookings/b-1');
  });
});
