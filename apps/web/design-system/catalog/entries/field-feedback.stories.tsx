import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { entry } from './field-feedback.entry';

const meta = {
  title: 'Components/Field feedback',
  component: FieldFeedback,
  parameters: { catalog: entry },
} satisfies Meta<typeof FieldFeedback>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Message: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="feedback-field">Telefone</Label>
      <Input
        id="feedback-field"
        aria-invalid
        aria-describedby="feedback-field-error"
        defaultValue="123"
      />
      <FieldFeedback id="feedback-field-error">Informe um telefone válido.</FieldFeedback>
    </div>
  ),
};
