import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { GalleryImage, GalleryModuleData } from '@ikaro/types';
import { GalleryModule } from '@/shells/hotsite/components/GalleryModule';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './gallery-module.entry';

const meta = {
  title: 'Components/Gallery module',
  component: GalleryModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof GalleryModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

// A photo is a small inline SVG, so the catalog needs no network and no upload.
const TINTS = ['#94a3b8', '#a8a29e', '#9ca3af', '#a1a1aa', '#9aa5b1', '#a3a3a3'];

function photo(index: number, overrides: Partial<GalleryImage> = {}): GalleryImage {
  const tint = encodeURIComponent(TINTS[index % TINTS.length]);
  const svg = `%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%3Crect width='400' height='300' fill='${tint}'/%3E%3Ccircle cx='${100 + index * 30}' cy='150' r='50' fill='white' fill-opacity='0.5'/%3E%3C/svg%3E`;
  return { url: `data:image/svg+xml,${svg}`, source: 'upload', ...overrides };
}

function photos(count: number): GalleryImage[] {
  return Array.from({ length: count }, (_, index) => photo(index));
}

function data(overrides: Partial<GalleryModuleData> = {}): GalleryModuleData {
  return {
    eyebrow: 'Nosso trabalho',
    title: 'Resultados que falam por si',
    layout: 'grid',
    maxVisible: 6,
    images: photos(6),
    ...overrides,
  };
}

function Gallery({
  overrides,
}: {
  readonly overrides?: Partial<GalleryModuleData>;
}): React.JSX.Element {
  return <GalleryModule data={data(overrides)} slug="lava-rapido" />;
}

const captioned = [
  photo(0, {
    photoType: 'before',
    caption: 'Antes: capô com marcas de sol',
    width: 400,
    height: 300,
  }),
  photo(1, { photoType: 'after', width: 300, height: 400 }),
  photo(2, { caption: 'Banco higienizado', width: 400, height: 300 }),
  photo(3, { width: 400, height: 400 }),
  photo(4, { width: 300, height: 400 }),
  photo(5, { width: 400, height: 300 }),
];

function AllLayouts(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Gallery overrides={{ layout: 'grid', maxVisible: 3 }} />
      <Gallery overrides={{ layout: 'masonry', images: captioned, title: 'Masonry' }} />
      <Gallery overrides={{ layout: 'featured', images: photos(5), title: 'Em destaque' }} />
      <Gallery overrides={{ layout: 'portfolio', images: photos(4), title: 'Portfólio' }} />
    </div>
  );
}

export const Grid: Story = {
  render: () => (
    <BrandedFrame>
      <Gallery />
    </BrandedFrame>
  ),
};

export const GridWithShowMore: Story = {
  render: () => (
    <BrandedFrame>
      <Gallery overrides={{ maxVisible: 3 }} />
    </BrandedFrame>
  ),
};

export const Masonry: Story = {
  render: () => (
    <BrandedFrame>
      <Gallery overrides={{ layout: 'masonry', images: captioned }} />
    </BrandedFrame>
  ),
};

export const BeforeAfterBadge: Story = {
  render: () => (
    <BrandedFrame>
      <Gallery overrides={{ images: captioned }} />
    </BrandedFrame>
  ),
};

export const FeaturedLeft: Story = {
  render: () => (
    <BrandedFrame>
      <Gallery overrides={{ layout: 'featured', images: photos(5) }} />
    </BrandedFrame>
  ),
};

export const FeaturedRight: Story = {
  render: () => (
    <BrandedFrame>
      <Gallery overrides={{ layout: 'featured', featuredPosition: 'right', images: photos(5) }} />
    </BrandedFrame>
  ),
};

export const FeaturedFallsBackToGrid: Story = {
  render: () => (
    <BrandedFrame>
      <Gallery overrides={{ layout: 'featured', images: photos(2) }} />
    </BrandedFrame>
  ),
};

export const Portfolio: Story = {
  render: () => (
    <BrandedFrame>
      <Gallery overrides={{ layout: 'portfolio', images: photos(4) }} />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllLayouts />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
