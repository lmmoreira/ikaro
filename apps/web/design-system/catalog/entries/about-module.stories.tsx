import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { AboutModuleData } from '@ikaro/types';
import { AboutModule } from '@/shells/hotsite/components/AboutModule';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './about-module.entry';

const meta = {
  title: 'Components/About module',
  component: AboutModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof AboutModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

// A 4x3 pixel, so no story loads a remote image.
const PHOTO =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3" fill="%23cbd5e1"/></svg>';

function data(overrides: Partial<AboutModuleData> = {}): AboutModuleData {
  return {
    title: 'Quem somos',
    eyebrow: 'Desde 2012',
    body: 'Somos uma equipe de **lavadores apaixonados** por carros.\n\nCuidamos de cada veículo como se fosse o nosso, com produtos de qualidade e hora marcada.\n\n- Atendimento de segunda a sábado\n- Produtos biodegradáveis',
    imageUrl: PHOTO,
    imagePosition: 'right',
    ...overrides,
  };
}

function About({
  overrides,
}: {
  readonly overrides?: Partial<AboutModuleData>;
}): React.JSX.Element {
  return <AboutModule data={data(overrides)} slug="lava-rapido" />;
}

function AllVariants(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <About />
      <About overrides={{ imagePosition: 'left' }} />
      <About overrides={{ variant: 'editorial' }} />
      <About overrides={{ variant: 'bleed' }} />
    </div>
  );
}

export const SplitPhotoRight: Story = {
  render: () => (
    <BrandedFrame>
      <About />
    </BrandedFrame>
  ),
};

export const SplitPhotoLeft: Story = {
  render: () => (
    <BrandedFrame>
      <About overrides={{ imagePosition: 'left' }} />
    </BrandedFrame>
  ),
};

export const Editorial: Story = {
  render: () => (
    <BrandedFrame>
      <About overrides={{ variant: 'editorial' }} />
    </BrandedFrame>
  ),
};

export const Bleed: Story = {
  render: () => (
    <BrandedFrame>
      <About overrides={{ variant: 'bleed' }} />
    </BrandedFrame>
  ),
};

export const WithoutPhoto: Story = {
  render: () => (
    <BrandedFrame>
      <About overrides={{ imageUrl: undefined, eyebrow: undefined }} />
    </BrandedFrame>
  ),
};

export const ShortContent: Story = {
  render: () => (
    <BrandedFrame>
      <About
        overrides={{
          imageUrl: undefined,
          eyebrow: undefined,
          title: 'Sobre nós',
          body: 'Lavagem com hora marcada.',
        }}
      />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllVariants />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
