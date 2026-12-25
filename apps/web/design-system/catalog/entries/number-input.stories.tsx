import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Label } from '@/shared/components/ui/label';
import { NumberInput } from '@/shared/components/ui/number-input';
import { entry } from './number-input.entry';

const meta = {
  title: 'Components/Number input',
  component: NumberInput,
  parameters: { catalog: entry },
} satisfies Meta<typeof NumberInput>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Suffix: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-xs gap-1.5">
      <Label htmlFor="number-suffix">Duração</Label>
      <NumberInput id="number-suffix" unit="min" defaultValue={45} />
    </div>
  ),
};

export const Prefix: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-xs gap-1.5">
      <Label htmlFor="number-prefix">Preço</Label>
      <NumberInput
        id="number-prefix"
        unit="R$"
        unitPosition="prefix"
        inputMode="decimal"
        step="0.01"
        defaultValue="49.90"
      />
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-xs gap-1.5">
      <Label htmlFor="number-invalid">Antecedência</Label>
      <NumberInput
        id="number-invalid"
        unit="dias"
        aria-invalid
        aria-describedby="number-invalid-error"
        defaultValue={-1}
      />
      <FieldFeedback id="number-invalid-error">Informe zero ou mais dias.</FieldFeedback>
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-xs gap-1.5">
      <Label htmlFor="number-disabled">Pontos</Label>
      <NumberInput id="number-disabled" unit="pts" defaultValue={100} disabled />
    </div>
  ),
};
