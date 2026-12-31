import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedChoiceChip } from '@/shared/components/hotsite/branded-choice-chip';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-choice-chip.entry';

const meta = {
  title: 'Components/Branded choice chip',
  component: BrandedChoiceChip,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedChoiceChip>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function AllStates(): React.JSX.Element {
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">Modalidade</legend>
      <BrandedChoiceChip selected>Todas</BrandedChoiceChip>
      <BrandedChoiceChip>Pilates</BrandedChoiceChip>
      <BrandedChoiceChip disabled>Yoga</BrandedChoiceChip>
    </fieldset>
  );
}

export const Selected: Story = {
  render: () => (
    <BrandedFrame>
      <BrandedChoiceChip selected>Todas</BrandedChoiceChip>
    </BrandedFrame>
  ),
};

export const Unselected: Story = {
  render: () => (
    <BrandedFrame>
      <BrandedChoiceChip>Pilates</BrandedChoiceChip>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
