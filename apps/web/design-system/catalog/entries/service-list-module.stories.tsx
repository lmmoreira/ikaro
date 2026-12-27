import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { HotsiteServiceResponse, ServiceListModuleData } from '@ikaro/types';
import { ServiceListModule } from '@/shells/hotsite/components/ServiceListModule';
import { hotsiteServiceBookingDefaults } from '@/test-utils';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './service-list-module.entry';

const meta = {
  title: 'Components/Service list module',
  component: ServiceListModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof ServiceListModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function service(
  id: string,
  name: string,
  description: string | null,
  amount: number,
  durationMinutes: number,
  overrides: Partial<HotsiteServiceResponse> = {},
): HotsiteServiceResponse {
  return {
    id,
    name,
    description,
    price: {
      amount,
      currency: 'BRL',
      formatted: `R$ ${amount.toFixed(2).replace('.', ',')}`,
    },
    durationMinutes,
    loyaltyPointsValue: Math.round(amount / 10),
    requiresPickupAddress: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...hotsiteServiceBookingDefaults,
    ...overrides,
  };
}

const SERVICES: readonly HotsiteServiceResponse[] = [
  service(
    '00000000-0000-4000-8000-000000000001',
    'Lavagem completa',
    'Lavagem externa e interna com cera.',
    150,
    60,
    { publicSlug: 'lavagem-completa' },
  ),
  service(
    '00000000-0000-4000-8000-000000000002',
    'Higienização interna',
    'Limpeza profunda de bancos e carpetes.',
    280,
    120,
  ),
  service('00000000-0000-4000-8000-000000000003', 'Lavagem simples', null, 60, 30),
];

function data(overrides: Partial<ServiceListModuleData> = {}): ServiceListModuleData {
  return {
    eyebrow: 'Nossos serviços',
    title: 'Escolha o seu serviço',
    showPrices: true,
    showPoints: true,
    layout: 'grid',
    ...overrides,
  };
}

function List({
  overrides,
  services = SERVICES,
}: {
  readonly overrides?: Partial<ServiceListModuleData>;
  readonly services?: readonly HotsiteServiceResponse[];
}): React.JSX.Element {
  return <ServiceListModule data={data(overrides)} slug="lava-rapido" services={services} />;
}

function AllLayouts(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <List />
      <List overrides={{ layout: 'list' }} />
      <List overrides={{ layout: 'numbered' }} />
      <List overrides={{ layout: 'feature-cards', cardColumns: 3 }} />
    </div>
  );
}

export const Grid: Story = {
  render: () => (
    <BrandedFrame>
      <List />
    </BrandedFrame>
  ),
};

export const GridRuled: Story = {
  render: () => (
    <BrandedFrame>
      <List overrides={{ cardTone: 'ruled' }} />
    </BrandedFrame>
  ),
};

export const ListLayout: Story = {
  render: () => (
    <BrandedFrame>
      <List overrides={{ layout: 'list' }} />
    </BrandedFrame>
  ),
};

export const Numbered: Story = {
  render: () => (
    <BrandedFrame>
      <List overrides={{ layout: 'numbered' }} />
    </BrandedFrame>
  ),
};

export const FeatureCardsTwoColumns: Story = {
  render: () => (
    <BrandedFrame>
      <List overrides={{ layout: 'feature-cards', cardColumns: 2 }} />
    </BrandedFrame>
  ),
};

export const FeatureCardsThreeColumns: Story = {
  render: () => (
    <BrandedFrame>
      <List overrides={{ layout: 'feature-cards', cardColumns: 3 }} />
    </BrandedFrame>
  ),
};

export const BookingAction: Story = {
  render: () => (
    <BrandedFrame>
      <List overrides={{ itemAction: 'booking', itemCtaLabel: 'Agendar' }} />
    </BrandedFrame>
  ),
};

export const DetailsAction: Story = {
  render: () => (
    <BrandedFrame>
      <List overrides={{ itemAction: 'details', itemCtaLabel: 'Ver detalhes' }} />
    </BrandedFrame>
  ),
};

export const PricesAndPointsHidden: Story = {
  render: () => (
    <BrandedFrame>
      <List overrides={{ showPrices: false, showPoints: false }} />
    </BrandedFrame>
  ),
};

export const Empty: Story = {
  render: () => (
    <BrandedFrame>
      <List services={[]} />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllLayouts />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
