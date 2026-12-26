import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/shared/components/ui/command';
import { entry } from './command.entry';

const meta = {
  title: 'Components/Command',
  component: Command,
  parameters: { catalog: entry },
} satisfies Meta<typeof Command>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function Example({ search }: { readonly search: string }): React.JSX.Element {
  return (
    <div data-catalog-frame="" className="max-w-xs rounded-md border border-border">
      <Command>
        <CommandInput placeholder="Buscar serviço" value={search} onValueChange={() => undefined} />
        <CommandList>
          <CommandGroup>
            <CommandItem value="lavagem simples">Lavagem simples</CommandItem>
            <CommandItem value="lavagem completa">Lavagem completa</CommandItem>
            <CommandItem value="polimento">Polimento</CommandItem>
            <CommandItem value="higienizacao" disabled>
              Higienização (indisponível)
            </CommandItem>
          </CommandGroup>
        </CommandList>
        <CommandEmpty>Nenhum serviço encontrado.</CommandEmpty>
      </Command>
    </div>
  );
}

export const Items: Story = { render: () => <Example search="" /> };

export const Filtered: Story = { render: () => <Example search="lavagem" /> };

export const Empty: Story = { render: () => <Example search="zzz" /> };
