import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DragHandle } from '@/shared/components/ui/drag-handle';
import { entry } from './drag-handle.entry';

const meta = {
  title: 'Components/Drag handle',
  component: DragHandle,
  parameters: { catalog: entry },
} satisfies Meta<typeof DragHandle>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function Row({ disabled }: { readonly disabled?: boolean }): React.JSX.Element {
  return (
    <div className="flex items-center gap-2 text-sm">
      <DragHandle label="Arrastar para reordenar" disabled={disabled} />
      <span>Início</span>
    </div>
  );
}

export const Default: Story = {
  render: () => <Row />,
};

export const Disabled: Story = {
  render: () => <Row disabled />,
};
