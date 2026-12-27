import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandCard } from '@/shells/hotsite/components/BrandCard';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './brand-card.entry';

const meta = {
  title: 'Components/Brand card',
  component: BrandCard,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandCard>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function AllStates(): React.JSX.Element {
  return (
    <div className="grid max-w-sm gap-4">
      <BrandCard name="Lava Rápido" tagline="Seu carro brilhando" testId="brand-card" />
      <BrandCard name="Lava Rápido" testId="brand-card" />
    </div>
  );
}

export const WithTagline: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-sm">
        <BrandCard name="Lava Rápido" tagline="Seu carro brilhando" testId="brand-card" />
      </div>
    </BrandedFrame>
  ),
};

export const NameOnly: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-sm">
        <BrandCard name="Lava Rápido" testId="brand-card" />
      </div>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
