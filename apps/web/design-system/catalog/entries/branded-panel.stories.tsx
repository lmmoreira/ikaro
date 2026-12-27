import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedMutedText } from '@/shared/components/hotsite/branded-muted-text';
import { BrandedPanel } from '@/shared/components/hotsite/branded-panel';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-panel.entry';

const meta = {
  title: 'Components/Branded panel',
  component: BrandedPanel,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedPanel>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function AllStates(): React.JSX.Element {
  return (
    <div className="grid max-w-md gap-4">
      <BrandedPanel className="p-4">
        <p>Lavagem completa</p>
        <BrandedMutedText>Cerca de 1 hora</BrandedMutedText>
      </BrandedPanel>
      <BrandedPanel label="Seu agendamento" className="p-4">
        <p>Sábado, 14h00</p>
        <BrandedMutedText>Confirmação enviada por e-mail</BrandedMutedText>
      </BrandedPanel>
    </div>
  );
}

export const Default: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-md">
        <BrandedPanel className="p-4">
          <p>Lavagem completa</p>
          <BrandedMutedText>Cerca de 1 hora</BrandedMutedText>
        </BrandedPanel>
      </div>
    </BrandedFrame>
  ),
};

export const WithLabel: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-md">
        <BrandedPanel label="Seu agendamento" className="p-4">
          <p>Sábado, 14h00</p>
          <BrandedMutedText>Confirmação enviada por e-mail</BrandedMutedText>
        </BrandedPanel>
      </div>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
