import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { BookingCtaModuleData } from '@ikaro/types';
import { BookingCtaModule } from '@/shells/hotsite/components/BookingCtaModule';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './booking-cta-module.entry';

const meta = {
  title: 'Components/Booking CTA module',
  component: BookingCtaModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof BookingCtaModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const TENANT_BRAND = { name: 'Lava-rápido Pinheiros', tagline: 'Seu carro brilhando' };

function data(overrides: Partial<BookingCtaModuleData> = {}): BookingCtaModuleData {
  return {
    variant: 'centered',
    eyebrow: 'Hora marcada',
    title: 'Agende sua lavagem',
    subtitle: 'Escolha o serviço, o dia e o horário em poucos toques.',
    ctaLabel: 'Agendar agora',
    bgStyle: 'primary',
    ...overrides,
  };
}

function Cta({
  overrides,
  withBrand = false,
}: {
  readonly overrides?: Partial<BookingCtaModuleData>;
  readonly withBrand?: boolean;
}): React.JSX.Element {
  return (
    <BookingCtaModule
      data={data(overrides)}
      slug="lava-rapido"
      tenantBrand={withBrand ? TENANT_BRAND : undefined}
    />
  );
}

function AllVariants(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Cta />
      <Cta overrides={{ bgStyle: 'background' }} />
      <Cta overrides={{ variant: 'left-aligned', rightPanel: 'brand-card' }} withBrand />
      <Cta overrides={{ variant: 'immersive' }} />
    </div>
  );
}

export const CenteredPrimaryBackground: Story = {
  render: () => (
    <BrandedFrame>
      <Cta />
    </BrandedFrame>
  ),
};

export const CenteredPageBackground: Story = {
  render: () => (
    <BrandedFrame>
      <Cta overrides={{ bgStyle: 'background' }} />
    </BrandedFrame>
  ),
};

export const LeftAlignedWithBrandCard: Story = {
  render: () => (
    <BrandedFrame>
      <Cta overrides={{ variant: 'left-aligned', rightPanel: 'brand-card' }} withBrand />
    </BrandedFrame>
  ),
};

export const Immersive: Story = {
  render: () => (
    <BrandedFrame>
      <Cta overrides={{ variant: 'immersive' }} />
    </BrandedFrame>
  ),
};

export const TitleAndButtonOnly: Story = {
  render: () => (
    <BrandedFrame>
      <Cta overrides={{ eyebrow: undefined, subtitle: undefined }} />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllVariants />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
