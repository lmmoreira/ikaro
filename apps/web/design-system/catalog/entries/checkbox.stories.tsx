import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Checkbox } from '@/shared/components/ui/checkbox';
import { Label } from '@/shared/components/ui/label';
import { entry } from './checkbox.entry';

const meta = {
  title: 'Components/Checkbox',
  component: Checkbox,
  parameters: { catalog: entry },
} satisfies Meta<typeof Checkbox>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Unchecked: Story = {
  render: () => (
    <span data-catalog-frame="" className="flex min-h-6 items-center gap-2 text-sm">
      <Checkbox id="checkbox-unchecked" />
      <Label
        className="mb-0 inline-flex min-h-6 items-center font-normal"
        htmlFor="checkbox-unchecked"
      >
        Receber lembretes
      </Label>
    </span>
  ),
};

export const Checked: Story = {
  render: () => (
    <span data-catalog-frame="" className="flex min-h-6 items-center gap-2 text-sm">
      <Checkbox id="checkbox-checked" defaultChecked />
      <Label
        className="mb-0 inline-flex min-h-6 items-center font-normal"
        htmlFor="checkbox-checked"
      >
        Receber lembretes
      </Label>
    </span>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid gap-2">
      <span className="flex min-h-6 items-center gap-2 text-sm">
        <Checkbox id="checkbox-1" disabled />
        <Label className="mb-0 inline-flex min-h-6 items-center font-normal" htmlFor="checkbox-1">
          Receber lembretes
        </Label>
      </span>
      <span className="flex min-h-6 items-center gap-2 text-sm">
        <Checkbox id="checkbox-2" disabled defaultChecked />
        <Label className="mb-0 inline-flex min-h-6 items-center font-normal" htmlFor="checkbox-2">
          Receber lembretes
        </Label>
      </span>
    </div>
  ),
};
