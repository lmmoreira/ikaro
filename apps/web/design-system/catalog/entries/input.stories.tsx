import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { entry } from './input.entry';

const meta = {
  title: 'Components/Input',
  component: Input,
  parameters: { catalog: entry },
} satisfies Meta<typeof Input>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="input-default">Nome</Label>
      <Input id="input-default" placeholder="Maria Souza" />
    </div>
  ),
};

export const Filled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="input-filled">E-mail</Label>
      <Input id="input-filled" type="email" defaultValue="maria@exemplo.com.br" />
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="input-invalid">Telefone</Label>
      <Input
        id="input-invalid"
        defaultValue="123"
        aria-invalid
        aria-describedby="input-invalid-error"
      />
      <FieldFeedback id="input-invalid-error">Informe um telefone válido.</FieldFeedback>
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="input-disabled">Identificador</Label>
      <Input id="input-disabled" defaultValue="srv-0042" disabled />
    </div>
  ),
};
