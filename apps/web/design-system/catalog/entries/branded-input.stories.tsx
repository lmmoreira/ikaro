import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedFieldFeedback } from '@/shared/components/hotsite/branded-field-feedback';
import { BrandedInput } from '@/shared/components/hotsite/branded-input';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-input.entry';

const meta = {
  title: 'Components/Branded input',
  component: BrandedInput,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedInput>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function Field({
  label,
  feedback,
  children,
}: {
  readonly label: string;
  readonly feedback?: React.ReactNode;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="grid max-w-sm gap-1.5">
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">{label}</span>
        {children}
      </label>
      {feedback}
    </div>
  );
}

function AllStates(): React.JSX.Element {
  return (
    <div className="grid max-w-sm gap-4">
      <Field label="Nome">
        <BrandedInput
          id="bi-all-name"
          className="h-10 w-full rounded-md px-3"
          placeholder="Maria Souza"
        />
      </Field>
      <Field label="E-mail">
        <BrandedInput
          id="bi-all-email"
          type="email"
          className="h-10 w-full rounded-md px-3"
          defaultValue="maria@exemplo.com.br"
        />
      </Field>
      <Field label="Telefone">
        <BrandedInput
          id="bi-all-phone"
          className="h-10 w-full rounded-md px-3"
          defaultValue="123"
          invalid
          aria-describedby="bi-all-phone-error"
        />
        <BrandedFieldFeedback id="bi-all-phone-error">
          Informe um telefone válido.
        </BrandedFieldFeedback>
      </Field>
      <Field label="Placa">
        <BrandedInput
          id="bi-all-disabled"
          className="h-10 w-full rounded-md px-3"
          disabled
          defaultValue="ABC1D23"
        />
      </Field>
    </div>
  );
}

export const Default: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="Nome">
        <BrandedInput
          id="bi-default"
          className="h-10 w-full rounded-md px-3"
          placeholder="Maria Souza"
        />
      </Field>
    </BrandedFrame>
  ),
};

export const Filled: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="E-mail">
        <BrandedInput
          id="bi-filled"
          type="email"
          className="h-10 w-full rounded-md px-3"
          defaultValue="maria@exemplo.com.br"
        />
      </Field>
    </BrandedFrame>
  ),
};

export const Invalid: Story = {
  render: () => (
    <BrandedFrame>
      <Field
        label="Telefone"
        feedback={
          <BrandedFieldFeedback id="bi-invalid-error">
            Informe um telefone válido.
          </BrandedFieldFeedback>
        }
      >
        <BrandedInput
          id="bi-invalid"
          className="h-10 w-full rounded-md px-3"
          defaultValue="123"
          invalid
          aria-describedby="bi-invalid-error"
        />
      </Field>
    </BrandedFrame>
  ),
};

export const Disabled: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="Placa">
        <BrandedInput
          id="bi-disabled"
          className="h-10 w-full rounded-md px-3"
          disabled
          defaultValue="ABC1D23"
        />
      </Field>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
