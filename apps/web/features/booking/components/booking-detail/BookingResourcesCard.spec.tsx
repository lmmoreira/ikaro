// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BookingLineResourceEntry } from '@ikaro/types';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { BookingResourcesCard } from './BookingResourcesCard';

const entry = (overrides: Partial<BookingLineResourceEntry>): BookingLineResourceEntry => ({
  lineId: 'line-1',
  serviceName: 'Reserva de sala',
  resourceType: 'ROOM',
  requirementId: null,
  requirementLabel: null,
  resourceName: 'Sala Aurora',
  origin: null,
  quantity: null,
  ...overrides,
});

describe('BookingResourcesCard', () => {
  it('renders nothing when the booking has no resources', () => {
    renderWithIntl(<BookingResourcesCard resources={[]} />);

    expect(screen.queryByTestId('booking-resources-card')).not.toBeInTheDocument();
  });

  it('shows each resource under its type with who picked it', () => {
    renderWithIntl(
      <BookingResourcesCard
        resources={[
          entry({ origin: 'CUSTOMER_CHOICE' }),
          entry({
            resourceType: 'STAFF',
            resourceName: 'Marcos Lima',
            origin: 'SYSTEM_ASSIGNED',
          }),
        ]}
      />,
    );

    expect(screen.getByText('Sala')).toBeInTheDocument();
    expect(screen.getByText('Sala Aurora')).toBeInTheDocument();
    expect(screen.getByText('escolhido pelo cliente')).toBeInTheDocument();
    expect(screen.getByText('Profissional')).toBeInTheDocument();
    expect(screen.getByText('Marcos Lima')).toBeInTheDocument();
    expect(screen.getByText('atribuído pelo sistema')).toBeInTheDocument();
  });

  it('shows a pool by its quantity, without naming a unit and without an origin tag', () => {
    renderWithIntl(
      <BookingResourcesCard
        resources={[entry({ resourceType: 'EQUIPMENT', resourceName: null, quantity: 2 })]}
      />,
    );

    expect(screen.getByText('Equipamento')).toBeInTheDocument();
    expect(screen.getByText('Do conjunto')).toBeInTheDocument();
    expect(screen.getByText('2 unidades reservadas')).toBeInTheDocument();
    expect(screen.queryByText('escolhido pelo cliente')).not.toBeInTheDocument();
    expect(screen.queryByText('atribuído pelo sistema')).not.toBeInTheDocument();
  });

  it('shows no origin tag when the service no longer declares the requirement', () => {
    renderWithIntl(<BookingResourcesCard resources={[entry({ origin: null })]} />);

    expect(screen.getByText('Sala Aurora')).toBeInTheDocument();
    expect(screen.queryByText('escolhido pelo cliente')).not.toBeInTheDocument();
  });

  describe('two resources of one type (TD72)', () => {
    const lightingKit = entry({
      resourceType: 'EQUIPMENT',
      requirementId: '30000000-0000-4000-8000-000000000001',
      requirementLabel: 'Kit de iluminação',
      resourceName: 'Kit Softbox',
      origin: 'CUSTOMER_CHOICE',
    });
    const camera = entry({
      resourceType: 'EQUIPMENT',
      requirementId: '30000000-0000-4000-8000-000000000002',
      requirementLabel: 'Câmera do estúdio',
      resourceName: 'Câmera full frame A',
      origin: 'CUSTOMER_CHOICE',
    });

    it('draws one row per requirement, "<type> · <label>", each with its origin badge', () => {
      renderWithIntl(<BookingResourcesCard resources={[lightingKit, camera]} />);

      expect(screen.getByText('Equipamento · Kit de iluminação')).toBeInTheDocument();
      expect(screen.getByText('Kit Softbox')).toBeInTheDocument();
      expect(screen.getByText('Equipamento · Câmera do estúdio')).toBeInTheDocument();
      expect(screen.getByText('Câmera full frame A')).toBeInTheDocument();
      expect(screen.getAllByText('escolhido pelo cliente')).toHaveLength(2);
    });

    it('shows the type alone for a requirement without a label', () => {
      renderWithIntl(
        <BookingResourcesCard
          resources={[entry({ resourceType: 'ROOM', requirementId: lightingKit.requirementId })]}
        />,
      );

      expect(screen.getByText('Sala')).toBeInTheDocument();
      expect(screen.queryByText(/·/)).not.toBeInTheDocument();
    });

    it('renders every row of several resources with no requirement id, with no key warning', () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      renderWithIntl(
        <BookingResourcesCard
          resources={[
            entry({ resourceType: 'EQUIPMENT', resourceName: 'Projetor antigo' }),
            entry({ resourceType: 'EQUIPMENT', resourceName: 'Tela antiga' }),
          ]}
        />,
      );

      expect(screen.getByText('Projetor antigo')).toBeInTheDocument();
      expect(screen.getByText('Tela antiga')).toBeInTheDocument();
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });

    it('has no key warning and no accessibility violation with two same-type rows', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { container } = renderWithIntl(
        <BookingResourcesCard resources={[lightingKit, camera]} />,
      );

      expect(errors).not.toHaveBeenCalled();
      expect(await axe(container)).toHaveNoViolations();
      errors.mockRestore();
    });
  });
});
