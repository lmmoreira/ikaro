import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { RadioField } from '@/shared/components/ui/radio-field';
import { entry } from './radio-field.entry';

const meta = {
  title: 'Components/Radio field',
  component: RadioField,
  parameters: { catalog: entry },
} satisfies Meta<typeof RadioField>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Group: Story = {
  render: () => (
    <fieldset data-catalog-frame="" className="grid gap-2">
      <legend className="mb-1 text-sm font-semibold">Tipo de cobrança</legend>
      <RadioField name="billing-field" value="month" label="Mensal" defaultChecked />
      <RadioField name="billing-field" value="year" label="Anual" />
    </fieldset>
  ),
};

export const WithHintAndTrailing: Story = {
  render: () => (
    <fieldset data-catalog-frame="" className="grid max-w-sm gap-2">
      <legend className="mb-1 text-sm font-semibold">Plano</legend>
      <RadioField
        name="plan-field"
        value="basic"
        label="Básico"
        hint="Até 3 profissionais"
        trailing="R$ 49"
        defaultChecked
      />
      <RadioField
        name="plan-field"
        value="pro"
        label="Profissional"
        hint="Profissionais ilimitados"
        trailing="R$ 99"
      />
    </fieldset>
  ),
};

export const Menu: Story = {
  render: () => (
    <fieldset data-catalog-frame="" className="max-w-xs">
      <legend className="sr-only">Posição</legend>
      <RadioField variant="menu" name="position-field" value="tl" label="Canto superior esquerdo" />
      <RadioField
        variant="menu"
        name="position-field"
        value="br"
        label="Canto inferior direito"
        defaultChecked
      />
    </fieldset>
  ),
};

export const Disabled: Story = {
  render: () => (
    <fieldset data-catalog-frame="" className="grid gap-2" disabled>
      <legend className="mb-1 text-sm font-semibold">Tipo de cobrança</legend>
      <RadioField name="billing-field-disabled" value="month" label="Mensal" defaultChecked />
      <RadioField name="billing-field-disabled" value="year" label="Anual" />
    </fieldset>
  ),
};

export const SrOnlyLabel: Story = {
  render: () => (
    <fieldset data-catalog-frame="" className="flex items-center gap-3 text-sm">
      <legend className="sr-only">Escolher profissional</legend>
      <RadioField srOnlyLabel name="who-field" value="ana" label="Escolher Ana" defaultChecked />
      <span aria-hidden>Ana Lima</span>
    </fieldset>
  ),
};
