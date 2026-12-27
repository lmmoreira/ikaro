import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BrandedFieldFeedback } from '@/shared/components/hotsite/branded-field-feedback';
import { BrandedTextarea } from '@/shared/components/hotsite/branded-textarea';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './branded-textarea.entry';

const meta = {
  title: 'Components/Branded textarea',
  component: BrandedTextarea,
  parameters: { catalog: entry },
} satisfies Meta<typeof BrandedTextarea>;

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

const cls = 'w-full rounded-md px-3 py-2';

function AllStates(): React.JSX.Element {
  return (
    <div className="grid max-w-sm gap-4">
      <Field label="Observações">
        <BrandedTextarea
          id="bt-all-note"
          rows={3}
          className={cls}
          placeholder="Algo que devemos saber?"
        />
      </Field>
      <Field label="Mensagem">
        <BrandedTextarea
          id="bt-all-filled"
          rows={3}
          className={cls}
          defaultValue="Prefiro o período da manhã."
        />
      </Field>
      <Field
        label="Descrição"
        feedback={
          <BrandedFieldFeedback id="bt-all-invalid-error">Descreva o pedido.</BrandedFieldFeedback>
        }
      >
        <BrandedTextarea
          id="bt-all-invalid"
          rows={3}
          className={cls}
          invalid
          aria-describedby="bt-all-invalid-error"
        />
      </Field>
      <Field label="Comentário">
        <BrandedTextarea
          id="bt-all-disabled"
          rows={3}
          className={cls}
          disabled
          defaultValue="Campo indisponível."
        />
      </Field>
    </div>
  );
}

export const Default: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="Observações">
        <BrandedTextarea
          id="bt-default"
          rows={3}
          className={cls}
          placeholder="Algo que devemos saber?"
        />
      </Field>
    </BrandedFrame>
  ),
};

export const Filled: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="Mensagem">
        <BrandedTextarea
          id="bt-filled"
          rows={3}
          className={cls}
          defaultValue="Prefiro o período da manhã."
        />
      </Field>
    </BrandedFrame>
  ),
};

export const Invalid: Story = {
  render: () => (
    <BrandedFrame>
      <Field
        label="Descrição"
        feedback={
          <BrandedFieldFeedback id="bt-invalid-error">Descreva o pedido.</BrandedFieldFeedback>
        }
      >
        <BrandedTextarea
          id="bt-invalid"
          rows={3}
          className={cls}
          invalid
          aria-describedby="bt-invalid-error"
        />
      </Field>
    </BrandedFrame>
  ),
};

export const Disabled: Story = {
  render: () => (
    <BrandedFrame>
      <Field label="Comentário">
        <BrandedTextarea
          id="bt-disabled"
          rows={3}
          className={cls}
          disabled
          defaultValue="Campo indisponível."
        />
      </Field>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
