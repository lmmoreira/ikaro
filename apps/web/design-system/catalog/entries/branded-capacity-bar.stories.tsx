import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedCapacityBar } from '@/shared/components/hotsite/branded-capacity-bar';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-capacity-bar.entry';

const meta = {
  title: 'Components/Branded capacity bar',
  component: BrandedCapacityBar,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedCapacityBar>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function AllStates(): React.JSX.Element {
  return (
    <div className="grid max-w-sm gap-4">
      <BrandedCapacityBar reserved={0} capacity={4} label="4 vagas livres" />
      <BrandedCapacityBar reserved={2} capacity={4} label="2 vagas livres" />
      <BrandedCapacityBar reserved={4} capacity={4} label="Turma lotada" />
    </div>
  );
}

export const PartlyFull: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-sm">
        <BrandedCapacityBar reserved={2} capacity={4} label="2 vagas livres" />
      </div>
    </BrandedFrame>
  ),
};

export const Full: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-sm">
        <BrandedCapacityBar reserved={4} capacity={4} label="Turma lotada" />
      </div>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
