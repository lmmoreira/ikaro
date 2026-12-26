import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Button } from '@/shared/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover';
import { entry } from './popover.entry';

const meta = {
  title: 'Components/Popover',
  component: Popover,
  parameters: { catalog: entry },
} satisfies Meta<typeof Popover>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function Example({ open }: { readonly open: boolean }): React.JSX.Element {
  return (
    <div data-catalog-frame="" className="pb-40">
      <Popover defaultOpen={open}>
        <PopoverTrigger asChild>
          <Button variant="outline">Novo agendamento</Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 text-sm" aria-label="Tipo de agendamento">
          Escolha o tipo de agendamento que deseja criar.
        </PopoverContent>
      </Popover>
    </div>
  );
}

export const Closed: Story = { render: () => <Example open={false} /> };

export const Open: Story = { render: () => <Example open /> };
