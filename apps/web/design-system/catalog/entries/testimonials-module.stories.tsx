import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { Testimonial, TestimonialsModuleData } from '@ikaro/types';
import { TestimonialsModule } from '@/shells/hotsite/components/TestimonialsModule';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './testimonials-module.entry';

const meta = {
  title: 'Components/Testimonials module',
  component: TestimonialsModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof TestimonialsModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

// A tiny inline SVG, so the catalog needs no network.
const AVATAR =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%2394a3b8'/%3E%3Ccircle cx='48' cy='38' r='16' fill='white' fill-opacity='0.7'/%3E%3C/svg%3E";

const ITEMS: Testimonial[] = [
  {
    authorName: 'Mariana Souza',
    text: 'Entreguei o carro sujo e voltei para um carro de vitrine. Atendimento impecável.',
    rating: 5,
    avatarUrl: AVATAR,
  },
  {
    authorName: 'Carlos Pereira',
    text: 'Agendei pelo site em um minuto e o serviço terminou antes do combinado.',
    rating: 4,
  },
  {
    authorName: 'Fernanda Lima',
    text: 'A higienização interna tirou um cheiro que eu achava que nunca ia sair.',
  },
];

function data(overrides: Partial<TestimonialsModuleData> = {}): TestimonialsModuleData {
  return {
    eyebrow: 'Quem já passou por aqui',
    title: 'O que dizem nossos clientes',
    layout: 'grid',
    items: ITEMS,
    ...overrides,
  };
}

function Testimonials({
  overrides,
}: {
  readonly overrides?: Partial<TestimonialsModuleData>;
}): React.JSX.Element {
  return <TestimonialsModule data={data(overrides)} slug="lava-rapido" />;
}

function AllLayouts(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Testimonials />
      <Testimonials overrides={{ layout: 'carousel' }} />
      <Testimonials overrides={{ layout: 'editorial-quote' }} />
    </div>
  );
}

export const Grid: Story = {
  render: () => (
    <BrandedFrame>
      <Testimonials />
    </BrandedFrame>
  ),
};

export const Carousel: Story = {
  render: () => (
    <BrandedFrame>
      <Testimonials overrides={{ layout: 'carousel' }} />
    </BrandedFrame>
  ),
};

export const CarouselWithOneQuote: Story = {
  render: () => (
    <BrandedFrame>
      <Testimonials overrides={{ layout: 'carousel', items: ITEMS.slice(0, 1) }} />
    </BrandedFrame>
  ),
};

export const EditorialQuote: Story = {
  render: () => (
    <BrandedFrame>
      <Testimonials overrides={{ layout: 'editorial-quote' }} />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllLayouts />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
