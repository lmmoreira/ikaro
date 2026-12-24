import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Button } from '@/shared/components/ui/button';
import { entry } from './action-pane.entry';

const ACTIONS = (
  <>
    <Button className="w-full">Salvar alterações</Button>
    <Button variant="outline" className="w-full">
      Cancelar
    </Button>
  </>
);

const withFrame: Decorator = (Story) => (
  <div data-catalog-frame="" className="p-4 lg:grid lg:grid-cols-[1fr_20rem] lg:gap-4">
    <div data-catalog-filler="" className="mb-4 text-sm text-muted-foreground">
      Conteúdo do formulário
    </div>
    <Story />
  </div>
);

const meta: Meta<typeof ActionPane> = {
  title: 'Components/Action pane',
  component: ActionPane,
  parameters: { catalog: entry, layout: 'fullscreen' },
  args: { actions: ACTIONS },
  decorators: [withFrame],
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithErrorFeedback: Story = {
  args: {
    feedback: {
      variant: 'error',
      title: 'Não foi possível salvar',
      body: 'Informe o nome do serviço.',
    },
  },
};

export const WithSuccessFeedback: Story = {
  args: { feedback: { variant: 'success', title: 'Alterações salvas' } },
};

export const WithDesktopTop: Story = {
  args: {
    desktopTop: <div className="rounded-lg border border-border p-3 text-sm">Resumo do pedido</div>,
  },
};

export const WithMobileActions: Story = {
  args: { mobileActions: <Button className="w-full">Continuar</Button> },
};
