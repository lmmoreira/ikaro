// @vitest-environment jsdom
import { renderWithIntl, hotsiteServiceBookingDefaults } from '@/test-utils';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AvailabilityResponse,
  Address,
  BookingResponse,
  DaySummary,
  HotsiteAddressSpec,
  HotsiteServiceResponse,
  CustomerProfileResponse,
} from '@ikaro/types';
import {
  createAuthenticatedBooking,
  createBooking,
  fetchPublicIntakeSchema,
  fetchServiceResourceOptions,
} from '@/features/booking/api/public';
import { ApiError } from '@/shared/lib/api/errors';
import { getHotsiteCustomerProfile } from '@/features/platform/hotsite/api/customers';
import {
  fetchAvailability,
  fetchAvailabilitySummary,
} from '@/features/platform/hotsite/api/schedule';
import { BookingForm } from './BookingForm';

// The fixtures use fixed 2026-06-15 slots; the picker hides a slot that has already started, so the
// clock is pinned to the morning of that day.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-15T08:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

const BR_ADDRESS_SPEC: HotsiteAddressSpec = {
  postalLabel: 'CEP',
  postalPlaceholder: '00000-000',
  stateLabel: 'UF',
  requireNeighborhood: true,
  neighborhoodLabel: 'Bairro',
  streetLabel: 'Rua',
  numberLabel: 'Número',
  complementLabel: 'Complemento',
  cityLabel: 'Cidade',
  lookupService: 'viacep',
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/features/booking/api/public', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/booking/api/public')>();
  return {
    ...actual,
    createBooking: vi.fn(),
    createAuthenticatedBooking: vi.fn(),
    createAttachmentSignedUrl: vi.fn(),
    fetchPublicIntakeSchema: vi.fn(),
    fetchServiceResourceOptions: vi.fn(),
  };
});

vi.mock('@/features/platform/hotsite/api/customers', () => ({
  getHotsiteCustomerProfile: vi.fn(),
}));

vi.mock('@/features/platform/hotsite/api/schedule', () => ({
  fetchAvailabilitySummary: vi.fn(),
  fetchAvailability: vi.fn(),
}));

function makeService(overrides?: Partial<HotsiteServiceResponse>): HotsiteServiceResponse {
  return {
    id: 'svc-1',
    name: 'Lavagem Completa',
    description: 'Lavagem externa e interna',
    price: { amount: 150, currency: 'BRL', formatted: 'R$ 150,00' },
    durationMinutes: 60,
    loyaltyPointsValue: 10,
    requiresPickupAddress: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...hotsiteServiceBookingDefaults,
    ...overrides,
  };
}

function bookingResponse(line: Partial<BookingResponse['lines'][number]> = {}): BookingResponse {
  return {
    bookingId: 'booking-1',
    status: 'PENDING',
    scheduledAt: '2026-06-15T12:00:00.000Z',
    totalPrice: { amount: 150, currency: 'BRL' },
    totalDurationMins: 60,
    pickupAddress: null,
    beforeServicePhotoUrls: [],
    lines: [
      {
        lineId: 'line-1',
        serviceId: 'svc-1',
        priceAtBooking: { amount: 150, currency: 'BRL' },
        durationMinsAtBooking: 60,
        pointsValueAtBooking: 10,
        requiresPickupAddressAtBooking: false,
        ...line,
      },
    ],
  };
}

const day: DaySummary = { date: '2026-06-15', available: true, slotCount: 1 };
const slot = {
  startsAt: '2026-06-15T12:00:00.000Z',
  appointmentEndsAt: '2026-06-15T13:00:00.000Z',
  endsAt: '2026-06-15T13:00:00.000Z',
};
const availability: AvailabilityResponse = { date: '2026-06-15', available: true, slots: [slot] };
const pickupAddress: Address = {
  street: 'Rua das Acácias',
  number: '45',
  complement: '',
  neighborhood: 'Jardim América',
  city: 'Belo Horizonte',
  state: 'MG',
  zipCode: '30130-020',
};

async function advanceToStep3(
  user: ReturnType<typeof userEvent.setup>,
  services: HotsiteServiceResponse[],
  expectContactFields = true,
) {
  vi.mocked(fetchAvailabilitySummary).mockResolvedValue([day]);
  vi.mocked(fetchAvailability).mockResolvedValue(availability);

  renderWithIntl(
    <BookingForm
      slug="lavacar-beloauto"
      services={services}
      carouselDays={14}
      datePickerType="carousel"
      maxBookingAdvanceDays={90}
      timezone="UTC"
      phonePrefix="+55"
      addressSpec={BR_ADDRESS_SPEC}
    />,
  );

  await user.click(screen.getByRole('checkbox'));
  await user.click(screen.getByRole('button', { name: 'Próximo' }));

  const dayOptions = await screen.findAllByTestId('day-option');
  const dayBtn = dayOptions.find((el) => el.getAttribute('data-date') === day.date);
  expect(dayBtn).toBeTruthy();
  await user.click(dayBtn!);
  await user.click(await screen.findByText('09:00–10:00'));
  await user.click(screen.getByRole('button', { name: 'Próximo' }));

  if (expectContactFields) {
    await screen.findByLabelText('Nome');
  } else {
    await screen.findByText('Revisar pedido');
  }
}

async function fillContactFields(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Nome'), 'Maria Silva');
  await user.type(screen.getByLabelText('E-mail'), 'maria@example.com');
  await user.type(screen.getByLabelText('Telefone'), '11999999999');
  await user.click(screen.getByRole('button', { name: 'Próximo' }));
}

describe('BookingForm', () => {
  beforeEach(() => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(null);
    vi.mocked(fetchPublicIntakeSchema).mockResolvedValue({ active: null });
    vi.mocked(fetchServiceResourceOptions).mockResolvedValue({ requirements: [] });
  });

  afterEach(() => {
    vi.mocked(fetchAvailabilitySummary).mockReset();
    vi.mocked(fetchAvailability).mockReset();
    vi.mocked(createBooking).mockReset();
    vi.mocked(createAuthenticatedBooking).mockReset();
    vi.mocked(getHotsiteCustomerProfile).mockReset();
  });

  it('renders Step 1 with the service list', () => {
    renderWithIntl(
      <BookingForm
        slug="lavacar-beloauto"
        services={[makeService()]}
        carouselDays={14}
        datePickerType="carousel"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        phonePrefix="+55"
        addressSpec={BR_ADDRESS_SPEC}
      />,
    );

    expect(screen.getByText('Escolha os serviços')).toBeInTheDocument();
    expect(screen.getByText('Passo 1 de 4')).toBeInTheDocument();
  });

  it('offers only the window the selected services allow — the strictest of their effective windows', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([day]);
    const withWindow = (id: string, name: string, minHours: number, maxDays: number) =>
      makeService({
        id,
        name,
        bookingPolicy: {
          ...hotsiteServiceBookingDefaults.bookingPolicy,
          effectiveMinBookingAdvanceHours: minHours,
          effectiveMaxBookingAdvanceDays: maxDays,
        },
      });

    renderWithIntl(
      <BookingForm
        slug="lavacar-beloauto"
        services={[
          withWindow('svc-1', 'Lavagem Completa', 2, 60),
          withWindow('svc-2', 'Polimento', 24, 7),
        ]}
        carouselDays={14}
        datePickerType="carousel"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        phonePrefix="+55"
        addressSpec={BR_ADDRESS_SPEC}
      />,
    );

    await user.click(screen.getAllByRole('checkbox')[0]);
    await user.click(screen.getAllByRole('checkbox')[1]);
    await user.click(screen.getByRole('button', { name: 'Próximo' }));

    // 7 days is the smaller maximum, so the 14-day carousel is clamped to it.
    await vi.waitFor(() => {
      expect(fetchAvailabilitySummary).toHaveBeenCalled();
    });
    const [, from, to] = vi.mocked(fetchAvailabilitySummary).mock.calls[0];
    expect([from, to]).toEqual(['2026-06-15', '2026-06-21']);
  });

  it('moves to Step 2 after selecting a service', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([day]);

    renderWithIntl(
      <BookingForm
        slug="lavacar-beloauto"
        services={[makeService()]}
        carouselDays={14}
        datePickerType="carousel"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        phonePrefix="+55"
        addressSpec={BR_ADDRESS_SPEC}
      />,
    );

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Próximo' }));

    expect(screen.getByText('Escolha data e horário')).toBeInTheDocument();
    expect(screen.getByText('Passo 2 de 4')).toBeInTheDocument();
  });

  it('renders the carousel widget by default on Step 2', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([day]);

    renderWithIntl(
      <BookingForm
        slug="lavacar-beloauto"
        services={[makeService()]}
        carouselDays={14}
        datePickerType="carousel"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        phonePrefix="+55"
        addressSpec={BR_ADDRESS_SPEC}
      />,
    );

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Próximo' }));

    expect(await screen.findAllByTestId('day-option')).not.toHaveLength(0);
    expect(screen.queryByTestId('calendar-day')).not.toBeInTheDocument();
  });

  it('renders the calendar widget when datePickerType is calendar', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchAvailabilitySummary).mockResolvedValue([day]);

    renderWithIntl(
      <BookingForm
        slug="lavacar-beloauto"
        services={[makeService()]}
        carouselDays={14}
        datePickerType="calendar"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        phonePrefix="+55"
        addressSpec={BR_ADDRESS_SPEC}
      />,
    );

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Próximo' }));

    expect(await screen.findAllByTestId('calendar-day')).not.toHaveLength(0);
    expect(screen.queryByTestId('day-option')).not.toBeInTheDocument();
  });

  it('moves to Step 3 after selecting a date and slot', async () => {
    const user = userEvent.setup();

    await advanceToStep3(user, [makeService()]);

    expect(screen.getByText('Seus dados')).toBeInTheDocument();
    expect(screen.getByText('Passo 3 de 4')).toBeInTheDocument();
  });

  it('shows the order review card with the selected service and date/time on Step 3', async () => {
    const user = userEvent.setup();

    await advanceToStep3(user, [makeService()]);

    expect(screen.getByText('Revisar pedido')).toBeInTheDocument();
    expect(screen.getByText('Lavagem Completa')).toBeInTheDocument();
    expect(screen.getByText('Segunda-feira, 15 de junho · 09:00 – 10:00')).toBeInTheDocument();
  });

  it('moves to Step 4 with a booking summary after filling personal info', async () => {
    const user = userEvent.setup();

    await advanceToStep3(user, [makeService()]);
    await fillContactFields(user);

    expect(screen.getByText('Confirme seu agendamento')).toBeInTheDocument();
    expect(screen.getByText('Passo 4 de 4')).toBeInTheDocument();
    expect(screen.getByText('Segunda-feira, 15 de junho · 09:00 – 10:00')).toBeInTheDocument();
  });

  it('shows the pickup address section in Step 1 when a selected service requires it', async () => {
    const user = userEvent.setup();
    const service = makeService({ requiresPickupAddress: true });

    renderWithIntl(
      <BookingForm
        slug="lavacar-beloauto"
        services={[service]}
        carouselDays={14}
        datePickerType="carousel"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        phonePrefix="+55"
        addressSpec={BR_ADDRESS_SPEC}
      />,
    );
    await user.click(screen.getByRole('checkbox'));

    expect(screen.getByText('Endereço de coleta')).toBeInTheDocument();
  });

  it('hides the contact fields on Step 3 for an authenticated customer', async () => {
    const user = userEvent.setup();
    const service = makeService();
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue({
      customerId: 'c-1',
      email: 'joao@example.com',
      name: 'João Silva',
      phone: '+5511999999999',
      defaultAddress: pickupAddress,
    } satisfies CustomerProfileResponse);

    await advanceToStep3(user, [service], false);

    expect(screen.queryByLabelText('Nome')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Telefone')).not.toBeInTheDocument();
    expect(screen.queryByTestId('toggle-contact-address')).not.toBeInTheDocument();
  });

  it('prefills the pickup address from the authenticated customer profile', async () => {
    const user = userEvent.setup();
    const service = makeService({ requiresPickupAddress: true });
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue({
      customerId: 'c-1',
      email: 'joao@example.com',
      name: 'João Silva',
      phone: '+5511999999999',
      defaultAddress: pickupAddress,
    });

    renderWithIntl(
      <BookingForm
        slug="lavacar-beloauto"
        services={[service]}
        carouselDays={14}
        datePickerType="carousel"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        phonePrefix="+55"
        addressSpec={BR_ADDRESS_SPEC}
      />,
    );

    await user.click(screen.getByRole('checkbox'));

    expect(await screen.findByDisplayValue(pickupAddress.street)).toBeInTheDocument();
    expect(screen.getByDisplayValue(pickupAddress.number)).toBeInTheDocument();
    expect(screen.getByDisplayValue(pickupAddress.neighborhood ?? '')).toBeInTheDocument();
    expect(screen.getByDisplayValue(pickupAddress.city)).toBeInTheDocument();
    expect(screen.getByDisplayValue(pickupAddress.state)).toBeInTheDocument();
    expect(screen.getByDisplayValue(pickupAddress.zipCode)).toBeInTheDocument();
  });

  it('submits authenticated bookings without contact fields through the authenticated endpoint', async () => {
    const user = userEvent.setup();
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue({
      customerId: 'c-1',
      email: 'joao@example.com',
      name: 'João Silva',
      phone: '+5511999999999',
      defaultAddress: pickupAddress,
    } satisfies CustomerProfileResponse);
    vi.mocked(createAuthenticatedBooking).mockResolvedValue(bookingResponse());

    await advanceToStep3(user, [makeService()], false);

    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    expect(createAuthenticatedBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        scheduledAt: slot.startsAt,
        serviceIds: ['svc-1'],
      }),
    );
    expect(createBooking).not.toHaveBeenCalled();
    const body = vi.mocked(createAuthenticatedBooking).mock.calls[0]![0];
    expect(body).not.toHaveProperty('contactName');
    expect(body).not.toHaveProperty('contactEmail');
    expect(body).not.toHaveProperty('contactPhone');
    expect(await screen.findByTestId('booking-success')).toBeInTheDocument();
  });

  it('submits the booking and shows the success message', async () => {
    const user = userEvent.setup();
    vi.mocked(createBooking).mockResolvedValue(bookingResponse());

    await advanceToStep3(user, [makeService()]);
    await fillContactFields(user);

    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    expect(await screen.findByTestId('booking-success')).toBeInTheDocument();
    expect(createBooking).toHaveBeenCalledWith(
      'lavacar-beloauto',
      expect.objectContaining({
        contactName: 'Maria Silva',
        contactEmail: 'maria@example.com',
        contactPhone: '+5511999999999',
        scheduledAt: slot.startsAt,
        serviceIds: ['svc-1'],
      }),
    );
  });

  it('shows the request copy when the created guest booking is PENDING', async () => {
    const user = userEvent.setup();
    vi.mocked(createBooking).mockResolvedValue(bookingResponse());

    await advanceToStep3(user, [makeService()]);
    await fillContactFields(user);
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    expect(
      await screen.findByRole('heading', { name: 'Solicitação enviada!' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Agendamento confirmado!')).not.toBeInTheDocument();
  });

  it('shows the confirmed copy when the created guest booking is APPROVED', async () => {
    const user = userEvent.setup();
    vi.mocked(createBooking).mockResolvedValue({ ...bookingResponse(), status: 'APPROVED' });

    await advanceToStep3(user, [makeService()]);
    await fillContactFields(user);
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    expect(
      await screen.findByRole('heading', { name: 'Agendamento confirmado!' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('booking-success')).toHaveTextContent(
      'Seu horário já está reservado.',
    );
    expect(screen.queryByText('Solicitação enviada!')).not.toBeInTheDocument();
  });

  it('shows the confirmed copy when the created customer booking is APPROVED', async () => {
    const user = userEvent.setup();
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue({
      customerId: 'c-1',
      email: 'joao@example.com',
      name: 'João Silva',
      phone: '+5511999999999',
      defaultAddress: pickupAddress,
    } satisfies CustomerProfileResponse);
    vi.mocked(createAuthenticatedBooking).mockResolvedValue({
      ...bookingResponse(),
      status: 'APPROVED',
    });

    await advanceToStep3(user, [makeService()], false);
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    expect(
      await screen.findByRole('heading', { name: 'Agendamento confirmado!' }),
    ).toBeInTheDocument();
    expect(createBooking).not.toHaveBeenCalled();
  });

  it.each([
    ['BOOKING_SLOT_UNAVAILABLE', 'O horário solicitado não está mais disponível.'],
    ['BOOKING_SLOT_CLOSED', 'O negócio está fechado no horário solicitado.'],
    [
      'BOOKING_OUTSIDE_BUSINESS_HOURS',
      'O horário solicitado está fora do horário de funcionamento.',
    ],
  ])(
    'returns to Step 2 with the catalogue message, drops the refused slot and reloads the list (%s)',
    async (code, message) => {
      const user = userEvent.setup();
      vi.mocked(createBooking).mockRejectedValue(new ApiError(409, 'refused', { code }));

      await advanceToStep3(user, [makeService()]);
      await fillContactFields(user);
      const loadsBefore = vi.mocked(fetchAvailability).mock.calls.length;

      await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

      expect(await screen.findByTestId('step2-error')).toHaveTextContent(message);
      expect(screen.getByText('Escolha data e horário')).toBeInTheDocument();
      expect(await screen.findByText('09:00–10:00')).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('button', { name: 'Próximo' })).toBeDisabled();
      expect(vi.mocked(fetchAvailability).mock.calls.length).toBeGreaterThan(loadsBefore);
    },
  );

  it('returns to Step 3 with an address-specific error message when the contact address is rejected', async () => {
    const user = userEvent.setup();
    vi.mocked(createBooking).mockRejectedValue(
      new ApiError(400, 'Invalid ZIP Code', {
        code: 'ADDRESS_POSTAL_CODE_INVALID',
        field: 'contactAddress',
      }),
    );

    await advanceToStep3(user, [makeService()]);
    await fillContactFields(user);

    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    expect(await screen.findByTestId('step3-submit-error')).toHaveTextContent(
      'O CEP informado é inválido.',
    );
    expect(screen.getByText('Seus dados')).toBeInTheDocument();
  });

  it('marks and focuses the contact address when the server rejects the contactAddress field', async () => {
    const user = userEvent.setup();
    vi.mocked(createBooking).mockRejectedValue(
      new ApiError(400, 'Invalid ZIP Code', {
        code: 'ADDRESS_POSTAL_CODE_INVALID',
        field: 'contactAddress',
      }),
    );

    await advanceToStep3(user, [makeService()]);
    await fillContactFields(user);
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    const message = await screen.findByTestId('step3-submit-error');
    const zip = document.getElementById('contact-address-zip-code');
    expect(zip).toHaveAttribute('aria-invalid', 'true');
    expect(zip).toHaveAttribute('aria-describedby', message.id);
    // the hook focuses after the commit that marks the address, one effect after the message
    await vi.waitFor(() => expect(zip).toHaveFocus());
  });

  it('falls back to the confirmation message and marks no input when the server names a field the wizard does not own', async () => {
    const user = userEvent.setup();
    vi.mocked(createBooking).mockRejectedValue(
      new ApiError(400, 'Invalid', { code: 'ADDRESS_POSTAL_CODE_INVALID', field: 'unknownField' }),
    );

    await advanceToStep3(user, [makeService()]);
    await fillContactFields(user);
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    expect(await screen.findByTestId('confirmation-error')).toHaveTextContent(
      'O CEP informado é inválido.',
    );
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it('returns to Step 1 with an address-specific error message when the pickup address is rejected', async () => {
    const user = userEvent.setup();
    const service = makeService({ requiresPickupAddress: true });
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue({
      customerId: 'c-1',
      email: 'joao@example.com',
      name: 'João Silva',
      phone: '+5511999999999',
      defaultAddress: pickupAddress,
    });
    vi.mocked(createAuthenticatedBooking).mockRejectedValue(
      new ApiError(400, 'Invalid ZIP Code', {
        code: 'ADDRESS_POSTAL_CODE_INVALID',
        field: 'pickupAddress',
      }),
    );

    await advanceToStep3(user, [service], false);
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    expect(await screen.findByTestId('step1-submit-error')).toHaveTextContent(
      'O CEP informado é inválido.',
    );
    expect(screen.getByText('Escolha os serviços')).toBeInTheDocument();
  });

  it('shows a generic error message for other submission failures', async () => {
    const user = userEvent.setup();
    vi.mocked(createBooking).mockRejectedValue(new Error('network error'));

    await advanceToStep3(user, [makeService()]);
    await fillContactFields(user);

    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }));

    expect(await screen.findByTestId('confirmation-error')).toHaveTextContent(
      'Algo deu errado. Tente novamente.',
    );
  });
});
