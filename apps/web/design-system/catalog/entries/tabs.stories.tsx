import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type TabsVariant,
} from '@/shared/components/ui/tabs';
import { entry } from './tabs.entry';

const meta = {
  title: 'Components/Tabs',
  component: Tabs,
  parameters: { catalog: entry },
} satisfies Meta<typeof Tabs>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function Example({
  variant,
  disabledSecond = false,
}: {
  readonly variant: TabsVariant;
  readonly disabledSecond?: boolean;
}): React.JSX.Element {
  return (
    <div data-catalog-frame="" className="max-w-md">
      <Tabs defaultValue="agenda">
        <TabsList variant={variant} aria-label="Seções do cliente">
          <TabsTrigger value="agenda">Agenda</TabsTrigger>
          <TabsTrigger value="historico" disabled={disabledSecond}>
            Histórico
          </TabsTrigger>
          <TabsTrigger value="pontos">Pontos</TabsTrigger>
        </TabsList>
        <TabsContent value="agenda" className="pt-3 text-sm">
          Próximos agendamentos do cliente.
        </TabsContent>
        <TabsContent value="historico" className="pt-3 text-sm">
          Agendamentos concluídos.
        </TabsContent>
        <TabsContent value="pontos" className="pt-3 text-sm">
          Saldo e resgates de fidelidade.
        </TabsContent>
      </Tabs>
    </div>
  );
}

export const Underline: Story = { render: () => <Example variant="underline" /> };

export const Segmented: Story = { render: () => <Example variant="segmented" /> };

export const DisabledTrigger: Story = {
  render: () => <Example variant="underline" disabledSecond />,
};
