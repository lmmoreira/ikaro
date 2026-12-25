import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FileInput } from '@/shared/components/ui/file-input';
import { Label } from '@/shared/components/ui/label';
import { entry } from './file-input.entry';

const meta = {
  title: 'Components/File input',
  component: FileInput,
  parameters: { catalog: entry },
} satisfies Meta<typeof FileInput>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const AsButtonLabel: Story = {
  render: () => (
    <Label
      htmlFor="file-input-story"
      data-catalog-frame=""
      className="mb-0 inline-flex min-h-9 cursor-pointer items-center rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground has-[input:focus-visible]:border-ring has-[input:focus-visible]:outline-hidden has-[input:focus-visible]:ring-1 has-[input:focus-visible]:ring-ring has-[input:disabled]:cursor-not-allowed has-[input:disabled]:opacity-50"
    >
      Adicionar imagem
      <FileInput id="file-input-story" accept="image/jpeg,image/png" />
    </Label>
  ),
};
