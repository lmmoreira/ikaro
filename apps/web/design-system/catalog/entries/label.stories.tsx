import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { entry } from './label.entry';

const meta = {
  title: 'Components/Label',
  component: Label,
  parameters: { catalog: entry },
} satisfies Meta<typeof Label>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-0">
      <Label htmlFor="label-default">Nome do serviço</Label>
      <Input id="label-default" defaultValue="Lavagem completa" />
    </div>
  ),
};
