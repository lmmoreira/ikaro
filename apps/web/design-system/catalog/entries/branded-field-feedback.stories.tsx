import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedFieldFeedback } from '@/shared/components/hotsite/branded-field-feedback';
import { BrandedInput } from '@/shared/components/hotsite/branded-input';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-field-feedback.entry';

const meta = {
  title: 'Components/Branded field feedback',
  component: BrandedFieldFeedback,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedFieldFeedback>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function AllStates(): React.JSX.Element {
  return (
    <div className="grid max-w-sm gap-4">
      <div>
        <span className="text-sm font-medium">Telefone</span>
        <BrandedInput
          aria-label="Telefone"
          id="bff-all-phone"
          className="h-10 w-full rounded-md px-3"
          defaultValue="123"
          invalid
          aria-describedby="bff-all-phone-error"
        />
        <BrandedFieldFeedback id="bff-all-phone-error">
          Informe um telefone válido.
        </BrandedFieldFeedback>
      </div>
      <BrandedFieldFeedback id="bff-all-empty">{null}</BrandedFieldFeedback>
    </div>
  );
}

export const Default: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-sm">
        <span className="text-sm font-medium">Telefone</span>
        <BrandedInput
          aria-label="Telefone"
          id="bff-default"
          className="h-10 w-full rounded-md px-3"
          defaultValue="123"
          invalid
          aria-describedby="bff-default-error"
        />
        <BrandedFieldFeedback id="bff-default-error">
          Informe um telefone válido.
        </BrandedFieldFeedback>
      </div>
    </BrandedFrame>
  ),
};

export const Empty: Story = {
  render: () => (
    <BrandedFrame>
      <div className="max-w-sm">
        <p className="text-sm">Sem mensagem, nada é desenhado abaixo.</p>
        <BrandedFieldFeedback id="bff-empty">{null}</BrandedFieldFeedback>
      </div>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
