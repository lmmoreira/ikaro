import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { HeroModuleData } from '@ikaro/types';
import { HeroModule } from '@/shells/hotsite/components/HeroModule';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './hero-module.entry';

const meta = {
  title: 'Components/Hero module',
  component: HeroModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof HeroModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function data(overrides: Partial<HeroModuleData> = {}): HeroModuleData {
  return {
    variant: 'centered',
    eyebrow: 'Lava-rápido em Pinheiros',
    title: 'Seu carro brilhando em 40 minutos',
    subtitle: 'Lavagem completa, cera e higienização com hora marcada.',
    ctaLabel: 'Agendar agora',
    ctaTarget: 'booking-form',
    secondaryCtaLabel: 'Ver serviços',
    secondaryCtaTarget: 'service-list',
    ...overrides,
  };
}

function Hero({ overrides }: { readonly overrides?: Partial<HeroModuleData> }): React.JSX.Element {
  return <HeroModule data={data(overrides)} slug="lava-rapido" />;
}

function AllVariants(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Hero />
      <Hero overrides={{ variant: 'left-aligned' }} />
      <Hero overrides={{ variant: 'immersive', secondaryCtaLabel: undefined }} />
    </div>
  );
}

export const Centered: Story = {
  render: () => (
    <BrandedFrame>
      <Hero />
    </BrandedFrame>
  ),
};

export const LeftAligned: Story = {
  render: () => (
    <BrandedFrame>
      <Hero overrides={{ variant: 'left-aligned' }} />
    </BrandedFrame>
  ),
};

export const Immersive: Story = {
  render: () => (
    <BrandedFrame>
      <Hero overrides={{ variant: 'immersive' }} />
    </BrandedFrame>
  ),
};

export const WithoutSecondaryAction: Story = {
  render: () => (
    <BrandedFrame>
      <Hero overrides={{ secondaryCtaLabel: undefined, secondaryCtaTarget: undefined }} />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllVariants />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
