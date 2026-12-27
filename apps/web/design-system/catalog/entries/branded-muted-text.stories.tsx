import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedMutedText } from '@/shared/components/hotsite/branded-muted-text';
import { BrandedPanel } from '@/shared/components/hotsite/branded-panel';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-muted-text.entry';

const meta = {
  title: 'Components/Branded muted text',
  component: BrandedMutedText,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedMutedText>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function AllStates(): React.JSX.Element {
  return (
    <BrandedPanel className="grid max-w-md gap-2 p-4">
      <BrandedMutedText>Cerca de 1 hora</BrandedMutedText>
      <p>
        Duração: <BrandedMutedText as="span">60 min</BrandedMutedText>
      </p>
      <BrandedMutedText as="div">3 vagas restantes</BrandedMutedText>
    </BrandedPanel>
  );
}

export const Paragraph: Story = {
  render: () => (
    <BrandedFrame>
      <BrandedPanel className="max-w-md p-4">
        <BrandedMutedText>Cerca de 1 hora</BrandedMutedText>
      </BrandedPanel>
    </BrandedFrame>
  ),
};

export const InlineSpan: Story = {
  render: () => (
    <BrandedFrame>
      <BrandedPanel className="max-w-md p-4">
        <p>
          Duração: <BrandedMutedText as="span">60 min</BrandedMutedText>
        </p>
      </BrandedPanel>
    </BrandedFrame>
  ),
};

export const Block: Story = {
  render: () => (
    <BrandedFrame>
      <BrandedPanel className="max-w-md p-4">
        <BrandedMutedText as="div">3 vagas restantes</BrandedMutedText>
      </BrandedPanel>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
