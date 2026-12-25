import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Label } from '@/shared/components/ui/label';
import { NativeSelect } from '@/shared/components/ui/native-select';
import { entry } from './native-select.entry';

const meta = {
  title: 'Components/Native select',
  component: NativeSelect,
  parameters: { catalog: entry },
} satisfies Meta<typeof NativeSelect>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

function Options(): React.JSX.Element {
  return (
    <>
      <option value="">Escolher</option>
      <option value="car">Carro</option>
      <option value="moto">Moto</option>
    </>
  );
}

export const Default: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="native-select-default">Tipo de veículo</Label>
      <NativeSelect id="native-select-default">
        <Options />
      </NativeSelect>
    </div>
  ),
};

export const Selected: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="native-select-selected">Tipo de veículo</Label>
      <NativeSelect id="native-select-selected" defaultValue="moto">
        <Options />
      </NativeSelect>
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="native-select-invalid">Tipo de veículo</Label>
      <NativeSelect
        id="native-select-invalid"
        aria-invalid
        aria-describedby="native-select-invalid-error"
      >
        <Options />
      </NativeSelect>
      <FieldFeedback id="native-select-invalid-error">Escolha um tipo.</FieldFeedback>
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="native-select-disabled">Tipo de veículo</Label>
      <NativeSelect id="native-select-disabled" defaultValue="car" disabled>
        <Options />
      </NativeSelect>
    </div>
  ),
};
