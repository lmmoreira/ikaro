import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedButton } from '@/shared/components/hotsite/branded-button';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-button.entry';

const meta = {
  title: 'Components/Branded button',
  component: BrandedButton,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedButton>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function AllStates(): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <BrandedButton variant="secondary">Voltar</BrandedButton>
      <BrandedButton>Confirmar vaga</BrandedButton>
      <BrandedButton disabled>Enviando…</BrandedButton>
    </div>
  );
}

export const Primary: Story = {
  render: () => (
    <BrandedFrame>
      <BrandedButton>Confirmar vaga</BrandedButton>
    </BrandedFrame>
  ),
};

export const Secondary: Story = {
  render: () => (
    <BrandedFrame>
      <BrandedButton variant="secondary">Voltar</BrandedButton>
    </BrandedFrame>
  ),
};

export const Disabled: Story = {
  render: () => (
    <BrandedFrame>
      <BrandedButton disabled>Enviando…</BrandedButton>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
