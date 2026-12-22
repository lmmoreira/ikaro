// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BookingRescheduleKeptPick } from '@ikaro/types';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { RescheduleKeptPicks } from './RescheduleKeptPicks';

const pick = (overrides: Partial<BookingRescheduleKeptPick>): BookingRescheduleKeptPick => ({
  serviceName: 'Ensaio Fotográfico',
  legName: null,
  legIndex: null,
  resourceType: 'EQUIPMENT',
  requirementId: null,
  requirementLabel: null,
  resourceName: 'Kit Softbox',
  ...overrides,
});

const lightingKit = pick({
  requirementId: '30000000-0000-4000-8000-000000000001',
  requirementLabel: 'Kit de iluminação',
});
const camera = pick({
  requirementId: '30000000-0000-4000-8000-000000000002',
  requirementLabel: 'Câmera do estúdio',
  resourceName: 'Câmera full frame A',
});

describe('RescheduleKeptPicks', () => {
  it('renders nothing when the booking has no kept pick', () => {
    renderWithIntl(<RescheduleKeptPicks keptPicks={[]} showServiceName={false} />);

    expect(screen.queryByTestId('reschedule-kept-picks')).not.toBeInTheDocument();
  });

  it('names a journey pick by its leg and, with several services, a flat pick by its service', () => {
    renderWithIntl(
      <RescheduleKeptPicks
        showServiceName
        keptPicks={[
          pick({
            serviceName: 'Jornada Spa Vitta',
            legName: 'Massagem',
            legIndex: 0,
            resourceType: 'STAFF',
            resourceName: 'Renata Souza',
          }),
          pick({ serviceName: 'Quadra', resourceName: 'Poltrona 1' }),
        ]}
      />,
    );

    expect(screen.getByText('Massagem · Profissional')).toBeInTheDocument();
    expect(screen.getByText('Renata Souza')).toBeInTheDocument();
    expect(screen.getByText('Quadra · Equipamento')).toBeInTheDocument();
    expect(screen.getByText('Poltrona 1')).toBeInTheDocument();
    expect(
      screen.getByText(/cancele este agendamento e faça uma nova reserva/),
    ).toBeInTheDocument();
  });

  it('drops the service name for a single flat service and shows each pick under its label', () => {
    renderWithIntl(
      <RescheduleKeptPicks showServiceName={false} keptPicks={[lightingKit, camera]} />,
    );

    expect(screen.getByText('Equipamento · Kit de iluminação')).toBeInTheDocument();
    expect(screen.getByText('Kit Softbox')).toBeInTheDocument();
    expect(screen.getByText('Equipamento · Câmera do estúdio')).toBeInTheDocument();
    expect(screen.getByText('Câmera full frame A')).toBeInTheDocument();
    expect(screen.queryByText(/Ensaio Fotográfico/)).not.toBeInTheDocument();
  });

  it('keeps the service name and the label when the booking holds several services', () => {
    renderWithIntl(<RescheduleKeptPicks showServiceName keptPicks={[lightingKit, camera]} />);

    expect(
      screen.getByText('Ensaio Fotográfico · Equipamento · Kit de iluminação'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Ensaio Fotográfico · Equipamento · Câmera do estúdio'),
    ).toBeInTheDocument();
  });

  it('keeps the leg name next to the label even for a single service', () => {
    renderWithIntl(
      <RescheduleKeptPicks
        showServiceName={false}
        keptPicks={[
          pick({ legName: 'Sessão', legIndex: 1, requirementLabel: 'Câmera do estúdio' }),
        ]}
      />,
    );

    expect(screen.getByText('Sessão · Equipamento · Câmera do estúdio')).toBeInTheDocument();
  });

  it('renders every pick whose requirement has no id, with no key warning', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { container } = renderWithIntl(
      <RescheduleKeptPicks
        showServiceName={false}
        keptPicks={[
          pick({ resourceName: 'Projetor antigo' }),
          pick({ resourceName: 'Tela antiga' }),
        ]}
      />,
    );

    expect(screen.getByText('Projetor antigo')).toBeInTheDocument();
    expect(screen.getByText('Tela antiga')).toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled();
    expect(await axe(container)).toHaveNoViolations();
    errors.mockRestore();
  });
});
