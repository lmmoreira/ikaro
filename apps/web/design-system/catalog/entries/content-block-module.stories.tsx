import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type {
  ContentBlockCollageCalloutData,
  ContentBlockImageStatementData,
  ContentBlockModuleData,
  ContentBlockProcessStepsData,
  ContentBlockTechnicalCalloutData,
  ContentBlockTrustGridData,
} from '@ikaro/types';
import { ContentBlockModule } from '@/shells/hotsite/components/ContentBlockModule';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './content-block-module.entry';

const meta = {
  title: 'Components/Content block module',
  component: ContentBlockModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof ContentBlockModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

// A 4x3 pixel, so no story loads a remote image.
const PHOTO =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3" fill="%23cbd5e1"/></svg>';

const COPY = {
  eyebrow: 'Por que nós',
  title: 'Cuidado de verdade com o seu carro',
  body: 'Trabalhamos com **produtos de qualidade** e hora marcada, sem filas.',
  cta: { label: 'Agendar agora', target: 'booking-form' },
} as const;

const TRUST_GRID: ContentBlockTrustGridData = {
  variant: 'trust-grid',
  ...COPY,
  items: [
    { label: 'Hora marcada', description: 'Sem fila e sem espera.' },
    { label: 'Produtos biodegradáveis', description: 'Cuidam do carro e do ambiente.' },
    { label: 'Equipe treinada' },
  ],
};

const PROCESS_STEPS: ContentBlockProcessStepsData = {
  variant: 'process-steps',
  ...COPY,
  items: [
    { title: 'Escolha', body: 'Selecione o serviço e o horário.' },
    { title: 'Deixe o carro', body: 'Nossa equipe recebe e confere o veículo.' },
    { title: 'Retire', body: 'Avisamos quando estiver pronto.', label: 'Pronto' },
  ],
};

const COLLAGE: ContentBlockCollageCalloutData = {
  variant: 'collage-callout',
  ...COPY,
  images: [
    { url: PHOTO, alt: 'Carro lavado' },
    { url: PHOTO },
    { url: PHOTO, alt: 'Interior higienizado' },
    { url: PHOTO },
  ],
};

const TECHNICAL: ContentBlockTechnicalCalloutData = {
  variant: 'technical-callout',
  ...COPY,
  facts: [
    { value: '40 min', label: 'Tempo médio' },
    { value: '12 anos', label: 'De experiência' },
    { value: '4,9', label: 'Nota dos clientes' },
  ],
};

const STATEMENT: ContentBlockImageStatementData = { variant: 'image-statement', ...COPY };

function Block({ data }: { readonly data: ContentBlockModuleData }): React.JSX.Element {
  return <ContentBlockModule data={data} slug="lava-rapido" />;
}

function AllVariants(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Block data={{ ...TRUST_GRID, appearance: 'tiles' }} />
      <Block data={{ ...PROCESS_STEPS, appearance: 'ruled' }} />
      <Block data={COLLAGE} />
      <Block data={{ ...TECHNICAL, factsPlacement: 'kicker' }} />
      <Block data={STATEMENT} />
    </div>
  );
}

export const TrustGridRule: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={{ ...TRUST_GRID, appearance: 'rule' }} />
    </BrandedFrame>
  ),
};

export const TrustGridTiles: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={{ ...TRUST_GRID, appearance: 'tiles' }} />
    </BrandedFrame>
  ),
};

export const ProcessStepsPlain: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={{ ...PROCESS_STEPS, appearance: 'plain' }} />
    </BrandedFrame>
  ),
};

export const ProcessStepsRuled: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={{ ...PROCESS_STEPS, appearance: 'ruled' }} />
    </BrandedFrame>
  ),
};

export const CollageCallout: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={COLLAGE} />
    </BrandedFrame>
  ),
};

export const TechnicalCalloutSide: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={{ ...TECHNICAL, factsPlacement: 'side' }} />
    </BrandedFrame>
  ),
};

export const TechnicalCalloutKicker: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={{ ...TECHNICAL, factsPlacement: 'kicker' }} />
    </BrandedFrame>
  ),
};

export const ImageStatement: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={STATEMENT} />
    </BrandedFrame>
  ),
};

export const ImmersiveStatement: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={{ variant: 'immersive-statement', ...COPY }} />
    </BrandedFrame>
  ),
};

export const WithoutCallToAction: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={{ ...TRUST_GRID, cta: undefined }} />
    </BrandedFrame>
  ),
};

export const TitleOnly: Story = {
  render: () => (
    <BrandedFrame>
      <Block data={{ variant: 'image-statement', title: 'Lavagem com hora marcada' }} />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllVariants />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
