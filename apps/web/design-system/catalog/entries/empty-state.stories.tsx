import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Repeat } from 'lucide-react';
import { EmptyState } from '@/shared/components/ui/empty-state';
import { Button } from '@/shared/components/ui/button';
import { entry } from './empty-state.entry';

const meta = {
  title: 'Components/Empty state',
  component: EmptyState,
  parameters: { catalog: entry },
} satisfies Meta<typeof EmptyState>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const icon = <Repeat className="h-10 w-10 text-subtle-foreground" aria-hidden="true" />;

export const WithAction: Story = {
  render: () => (
    <div className="max-w-md">
      <EmptyState
        icon={icon}
        title="Nenhuma reserva recorrente"
        body="Quando você criar uma reserva que se repete, ela aparece aqui."
        action={<Button className="mt-5">Nova reserva</Button>}
      />
    </div>
  ),
};

export const WithoutAction: Story = {
  render: () => (
    <div className="max-w-md">
      <EmptyState
        icon={icon}
        title="Nenhuma reserva recorrente"
        body="Quando você criar uma reserva que se repete, ela aparece aqui."
      />
    </div>
  ),
};
