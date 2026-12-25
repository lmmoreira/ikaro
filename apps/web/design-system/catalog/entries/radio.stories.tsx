import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Radio } from '@/shared/components/ui/radio';
import { Label } from '@/shared/components/ui/label';
import { entry } from './radio.entry';

const meta = {
  title: 'Components/Radio',
  component: Radio,
  parameters: { catalog: entry },
} satisfies Meta<typeof Radio>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Group: Story = {
  render: () => (
    <fieldset data-catalog-frame="" className="grid gap-2">
      <legend className="mb-1 text-sm font-semibold">Tipo de cobrança</legend>
      <span className="flex min-h-6 items-center gap-2 text-sm">
        <Radio id="radio-1" name="billing" value="month" defaultChecked />
        <Label className="mb-0 inline-flex min-h-6 items-center font-normal" htmlFor="radio-1">
          Mensal
        </Label>
      </span>
      <span className="flex min-h-6 items-center gap-2 text-sm">
        <Radio id="radio-2" name="billing" value="year" />
        <Label className="mb-0 inline-flex min-h-6 items-center font-normal" htmlFor="radio-2">
          Anual
        </Label>
      </span>
    </fieldset>
  ),
};

export const Disabled: Story = {
  render: () => (
    <fieldset data-catalog-frame="" className="grid gap-2" disabled>
      <legend className="mb-1 text-sm font-semibold">Tipo de cobrança</legend>
      <span className="flex min-h-6 items-center gap-2 text-sm">
        <Radio id="radio-3" name="billing-disabled" value="month" defaultChecked />
        <Label className="mb-0 inline-flex min-h-6 items-center font-normal" htmlFor="radio-3">
          Mensal
        </Label>
      </span>
      <span className="flex min-h-6 items-center gap-2 text-sm">
        <Radio id="radio-4" name="billing-disabled" value="year" />
        <Label className="mb-0 inline-flex min-h-6 items-center font-normal" htmlFor="radio-4">
          Anual
        </Label>
      </span>
    </fieldset>
  ),
};
