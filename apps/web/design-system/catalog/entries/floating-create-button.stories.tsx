import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FloatingCreateButton } from '@/shared/components/ui/floating-create-button';
import { entry } from './floating-create-button.entry';

const meta = {
  title: 'Components/Floating create button',
  component: FloatingCreateButton,
  parameters: { catalog: entry },
} satisfies Meta<typeof FloatingCreateButton>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <div data-catalog-frame="" className="relative h-48 translate-x-0 overflow-hidden">
      <p data-catalog-filler="" className="p-3 text-sm text-muted-foreground">
        A list screen; the button sits at the corner on a phone.
      </p>
      <FloatingCreateButton href="/dashboard/resources/new" label="Novo recurso" />
    </div>
  ),
};
