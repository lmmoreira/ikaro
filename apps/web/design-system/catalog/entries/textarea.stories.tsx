import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Label } from '@/shared/components/ui/label';
import { Textarea } from '@/shared/components/ui/textarea';
import { entry } from './textarea.entry';

const meta = {
  title: 'Components/Textarea',
  component: Textarea,
  parameters: { catalog: entry },
} satisfies Meta<typeof Textarea>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="textarea-default">Observações</Label>
      <Textarea id="textarea-default" placeholder="Algo que a equipe deva saber" />
    </div>
  ),
};

export const Filled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="textarea-filled">Observações</Label>
      <Textarea id="textarea-filled" defaultValue="Cliente prefere atendimento pela manhã." />
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="textarea-invalid">Motivo</Label>
      <Textarea id="textarea-invalid" aria-invalid aria-describedby="textarea-invalid-error" />
      <FieldFeedback id="textarea-invalid-error">Informe o motivo.</FieldFeedback>
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="textarea-disabled">Observações</Label>
      <Textarea id="textarea-disabled" defaultValue="Somente leitura." disabled />
    </div>
  ),
};
