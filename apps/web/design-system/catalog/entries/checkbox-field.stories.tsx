import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CheckboxField } from '@/shared/components/ui/checkbox-field';
import { entry } from './checkbox-field.entry';

const meta = {
  title: 'Components/Checkbox field',
  component: CheckboxField,
  parameters: { catalog: entry },
} satisfies Meta<typeof CheckboxField>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Inline: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid gap-2">
      <CheckboxField label="Aceita recorrência" />
      <CheckboxField label="Aceita recorrência" defaultChecked />
    </div>
  ),
};

export const WithHint: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-sm">
      <CheckboxField
        label="Permitir aviso de disponibilidade"
        hint="O cliente é avisado quando surgir uma vaga."
      />
    </div>
  ),
};

export const Menu: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-xs">
      <CheckboxField variant="menu" label="Precisa de ação" trailing={2} defaultChecked />
      <CheckboxField variant="menu" label="Confirmados" trailing={0} />
      <CheckboxField variant="menu" label="Hoje" />
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid gap-2">
      <CheckboxField label="Aceita recorrência" disabled />
      <CheckboxField label="Aceita recorrência" disabled defaultChecked />
    </div>
  ),
};

export const SrOnlyLabel: Story = {
  render: () => (
    <div data-catalog-frame="" className="flex items-center gap-3 text-sm">
      <CheckboxField srOnlyLabel label="Selecionar reserva de Ana" />
      <span aria-hidden>Ana Lima, 14:00</span>
    </div>
  ),
};
