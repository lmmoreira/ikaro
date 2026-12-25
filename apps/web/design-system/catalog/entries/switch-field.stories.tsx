import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { SwitchField } from '@/shared/components/ui/switch-field';

function Controlled({
  initial,
  hint,
  disabled,
}: {
  readonly initial: boolean;
  readonly hint?: string;
  readonly disabled?: boolean;
}): React.JSX.Element {
  const [checked, setChecked] = useState(initial);
  return (
    <SwitchField
      checked={checked}
      onChange={setChecked}
      label="Aprovação automática"
      hint={hint}
      disabled={disabled}
    />
  );
}
import { entry } from './switch-field.entry';

const meta = {
  title: 'Components/Switch field',
  component: SwitchField,
  parameters: { catalog: entry },
} satisfies Meta<typeof SwitchField>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Off: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-sm">
      <Controlled initial={false} />
    </div>
  ),
};

export const On: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-sm">
      <Controlled initial />
    </div>
  ),
};

export const WithHint: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-sm">
      <Controlled initial hint="Aprova agendamentos sem revisão manual." />
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-2">
      <Controlled initial={false} disabled />
      <Controlled initial disabled />
    </div>
  ),
};
