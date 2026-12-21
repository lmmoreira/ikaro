// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type {
  AvailableSlot,
  BookingResponse,
  HotsiteServiceResourceOptionsRequirement,
} from '@ikaro/types';
import type { ResourcePick } from '@/features/booking/model/resource-picks';
import { choiceRequirement, makeHotsiteService, renderWithIntl } from '@/test-utils';
import { BookingSubmittedDetails } from './BookingSubmittedDetails';

const slot: AvailableSlot = {
  startsAt: '2026-06-15T12:00:00.000Z',
  appointmentEndsAt: '2026-06-15T13:15:00.000Z',
  endsAt: '2026-06-15T13:15:00.000Z',
};

function makeBooking(
  lineOverrides: Partial<BookingResponse['lines'][number]> = {},
): BookingResponse {
  return {
    bookingId: 'b-1',
    status: 'PENDING',
    scheduledAt: slot.startsAt,
    totalPrice: { amount: 80, currency: 'BRL' },
    totalDurationMins: 75,
    pickupAddress: null,
    beforeServicePhotoUrls: [],
    lines: [
      {
        lineId: 'l-1',
        serviceId: 'svc-1',
        priceAtBooking: { amount: 80, currency: 'BRL' },
        durationMinsAtBooking: 75,
        pointsValueAtBooking: 0,
        requiresPickupAddressAtBooking: false,
        ...lineOverrides,
      },
    ],
  };
}

const staffRequirement: HotsiteServiceResourceOptionsRequirement = {
  requirementId: 'requirement-1',
  label: null,
  serviceId: 'svc-1',
  legIndex: null,
  resourceType: 'STAFF',
  selectionMode: 'CUSTOMER_CHOICE',
  requiredQuantity: 1,
  options: [{ resourceId: 'r-1', name: 'Renata Souza' }],
};
const staffPick: ResourcePick = { requirementId: 'requirement-1', resourceId: 'r-1' };

function renderDetails(props: {
  booking?: BookingResponse;
  service?: ReturnType<typeof makeHotsiteService>;
  picks?: ResourcePick[];
  requirements?: HotsiteServiceResourceOptionsRequirement[];
}) {
  renderWithIntl(
    <BookingSubmittedDetails
      services={[props.service ?? makeHotsiteService({ id: 'svc-1', name: 'Corte + Escova' })]}
      booking={props.booking ?? makeBooking()}
      selectedDate="2026-06-15"
      selectedSlot={slot}
      picks={props.picks ?? []}
      requirements={props.requirements ?? []}
    />,
  );
}

describe('BookingSubmittedDetails', () => {
  it('shows the service lines with the persisted price and duration, the date/time and the total', () => {
    renderDetails({});

    expect(
      screen.getByRole('heading', { name: 'Detalhes da sua solicitação' }),
    ).toBeInTheDocument();
    const line = screen.getByTestId('submitted-line');
    expect(line).toHaveTextContent('Corte + Escova');
    expect(line).toHaveTextContent('R$ 80,00 · 1h 15min');
    expect(screen.getByTestId('submitted-datetime')).toHaveTextContent(
      'Segunda-feira, 15 de junho · 09:00–10:15',
    );
    expect(screen.getByTestId('submitted-total')).toHaveTextContent('Total: R$ 80,00 · 1h 15min');
  });

  it('names the details a booking instead of a request once the booking is APPROVED', () => {
    renderDetails({ booking: { ...makeBooking(), status: 'APPROVED' } });

    expect(
      screen.getByRole('heading', { name: 'Detalhes do seu agendamento' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Detalhes da sua solicitação' }),
    ).not.toBeInTheDocument();
  });

  it('never shows the buffer-inclusive end of the slot (TD51-S01 regression)', () => {
    const buffered: AvailableSlot = {
      startsAt: '2026-06-15T12:00:00.000Z',
      appointmentEndsAt: '2026-06-15T13:15:00.000Z',
      endsAt: '2026-06-15T13:25:00.000Z',
    };

    const { container } = renderWithIntl(
      <BookingSubmittedDetails
        services={[makeHotsiteService({ id: 'svc-1', name: 'Corte + Escova' })]}
        booking={makeBooking()}
        selectedDate="2026-06-15"
        selectedSlot={buffered}
        picks={[]}
        requirements={[]}
      />,
    );

    expect(screen.getByTestId('submitted-datetime')).toHaveTextContent(
      'Segunda-feira, 15 de junho · 09:00–10:15',
    );
    expect(container).not.toHaveTextContent('10:25');
  });

  it('shows no resource row for a service without chosen or assigned resources (pool)', () => {
    renderDetails({});

    expect(screen.queryByTestId('submitted-resource')).not.toBeInTheDocument();
  });

  it('shows the chosen resource name from the picker state', () => {
    renderDetails({
      service: makeHotsiteService({
        id: 'svc-1',
        name: 'Corte + Escova',
        resourceRequirements: [choiceRequirement('STAFF')],
      }),
      picks: [staffPick],
      requirements: [staffRequirement],
    });

    expect(
      within(screen.getByTestId('submitted-resource')).getByText('Renata Souza'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('submitted-resource')).toHaveTextContent('Profissional:');
  });

  it('names two same-type picks by their requirement label, in the order of the service', () => {
    const equipment = (requirementId: string, label: string, name: string) => ({
      ...staffRequirement,
      requirementId,
      label,
      resourceType: 'EQUIPMENT' as const,
      options: [{ resourceId: `${requirementId}-r`, name }],
    });
    renderDetails({
      service: makeHotsiteService({
        id: 'svc-1',
        name: 'Ensaio fotográfico',
        resourceRequirements: [choiceRequirement('EQUIPMENT'), choiceRequirement('EQUIPMENT')],
      }),
      picks: [
        { requirementId: 'camera', resourceId: 'camera-r' },
        { requirementId: 'kit', resourceId: 'kit-r' },
      ],
      requirements: [
        equipment('kit', 'Kit de iluminação', 'Kit Softbox'),
        equipment('camera', 'Câmera do estúdio', 'Câmera full frame A'),
      ],
    });

    const rows = screen.getAllByTestId('submitted-resource');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Equipamento · Kit de iluminação: Kit Softbox');
    expect(rows[1]).toHaveTextContent('Equipamento · Câmera do estúdio: Câmera full frame A');
  });

  it('shows the staff name the system assigned for an AUTO_ANY requirement', () => {
    renderDetails({
      booking: makeBooking({ assignedResourceName: 'Camila Duarte' }),
      service: makeHotsiteService({
        id: 'svc-1',
        name: 'Corte + Escova',
        resourceRequirements: [{ type: 'STAFF', selectionMode: 'AUTO_ANY', requiredQuantity: 1 }],
      }),
    });

    expect(screen.getByTestId('submitted-resource')).toHaveTextContent(
      'Profissional: Camila Duarte',
    );
  });

  it('ignores a pick that has no matching option name', () => {
    renderDetails({ picks: [staffPick], requirements: [] });

    expect(screen.queryByTestId('submitted-resource')).not.toBeInTheDocument();
  });
});
