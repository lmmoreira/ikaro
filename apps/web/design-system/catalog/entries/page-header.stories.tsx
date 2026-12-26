import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Button } from '@/shared/components/ui/button';
import { PageHeader } from '@/shared/components/ui/page-header';
import { entry } from './page-header.entry';

const meta = {
  title: 'Components/Page header',
  component: PageHeader,
  parameters: { catalog: entry },
} satisfies Meta<typeof PageHeader>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

export const TitleOnly: Story = {
  render: () => (
    <div className="max-w-md">
      <PageHeader title="Minhas reservas" />
    </div>
  ),
};

export const EyebrowAndDescription: Story = {
  render: () => (
    <div className="max-w-md">
      <PageHeader
        eyebrow="Passo 2 de 3"
        title="Escolha o horário"
        description="Os horários livres aparecem em verde."
      />
    </div>
  ),
};

export const WithActions: Story = {
  render: () => (
    <div className="max-w-md">
      <PageHeader title="Equipe" actions={<Button size="sm">Convidar</Button>} />
    </div>
  ),
};
