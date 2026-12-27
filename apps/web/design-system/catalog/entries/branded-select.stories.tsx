import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedFieldFeedback } from '@/shared/components/hotsite/branded-field-feedback';
import { BrandedSelect } from '@/shared/components/hotsite/branded-select';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-select.entry';

const meta = {
  title: 'Components/Branded select',
  component: BrandedSelect,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedSelect>;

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

const cls = 'h-10 rounded-md px-3';

function Options(): React.JSX.Element {
  return (
    <>
      <option value="">Escolha um serviço</option>
      <option value="wash">Lavagem completa</option>
      <option value="polish">Polimento</option>
    </>
  );
}

function AllStates(): React.JSX.Element {
  return (
    <div className="grid max-w-sm gap-4">
      <Field
        label="Serviço"
        feedback={
          <BrandedFieldFeedback id="bs-all-invalid-error">Escolha um serviço.</BrandedFieldFeedback>
        }
      >
        <BrandedSelect id="bs-all-default" className={cls}>
          <Options />
        </BrandedSelect>
      </Field>
      <Field label="Serviço escolhido">
        <BrandedSelect id="bs-all-selected" className={cls} defaultValue="polish">
          <Options />
        </BrandedSelect>
      </Field>
      <Field label="Serviço obrigatório">
        <BrandedSelect
          id="bs-all-invalid"
          className={cls}
          invalid
          aria-describedby="bs-all-invalid-error"
        >
          <Options />
        </BrandedSelect>
      </Field>
      <Field
        label="Serviço indisponível"
        feedback={
          <BrandedFieldFeedback id="bs-invalid-error">Escolha um serviço.</BrandedFieldFeedback>
        }
      >
        <BrandedSelect id="bs-all-disabled" className={cls} disabled defaultValue="wash">
          <Options />
        </BrandedSelect>
      </Field>
    </div>
  );
}

export const Default: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="Serviço">
        <BrandedSelect id="bs-default" className={cls}>
          <Options />
        </BrandedSelect>
      </Field>
    </BrandedFrame>
  ),
};

export const Selected: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="Serviço escolhido">
        <BrandedSelect id="bs-selected" className={cls} defaultValue="polish">
          <Options />
        </BrandedSelect>
      </Field>
    </BrandedFrame>
  ),
};

export const Invalid: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="Serviço obrigatório">
        <BrandedSelect id="bs-invalid" className={cls} invalid aria-describedby="bs-invalid-error">
          <Options />
        </BrandedSelect>
      </Field>
    </BrandedFrame>
  ),
};

export const Disabled: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="Serviço indisponível">
        <BrandedSelect id="bs-disabled" className={cls} disabled defaultValue="wash">
          <Options />
        </BrandedSelect>
      </Field>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
