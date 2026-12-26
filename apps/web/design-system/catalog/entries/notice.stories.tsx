import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Notice } from '@/shared/components/ui/notice';
import { entry } from './notice.entry';

const meta = {
  title: 'Components/Notice',
  component: Notice,
  parameters: { catalog: entry },
} satisfies Meta<typeof Notice>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

export const Variants: Story = {
  render: () => (
    <div className="max-w-md space-y-3">
      <Notice variant="info" title="Seu período de teste termina em 3 dias">
        <p>Escolha um plano para continuar usando.</p>
      </Notice>
      <Notice variant="warning" title="Pagamento aguardando confirmação">
        <p>Assim que o banco confirmar, sua conta é liberada.</p>
      </Notice>
      <Notice variant="neutral" title="Sem cobranças neste mês">
        <p>Nada a pagar por enquanto.</p>
      </Notice>
    </div>
  ),
};

export const TitleOnly: Story = {
  render: () => (
    <div className="max-w-md">
      <Notice title="Sem cobranças neste mês" />
    </div>
  ),
};

export const BodyOnly: Story = {
  render: () => (
    <div className="max-w-md">
      <Notice variant="warning">
        <p>Assim que o banco confirmar, sua conta é liberada.</p>
      </Notice>
    </div>
  ),
};
