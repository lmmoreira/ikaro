import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SectionCard } from '@/shared/components/ui/section-card';
import { entry } from './section-card.entry';

const meta = {
  title: 'Components/Section card',
  component: SectionCard,
  parameters: { catalog: entry },
} satisfies Meta<typeof SectionCard>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <div className="max-w-sm">
      <SectionCard title="Dados do negócio">
        <p className="text-sm text-muted-foreground">Nome, endereço e telefone.</p>
      </SectionCard>
    </div>
  ),
};

export const Compact: Story = {
  render: () => (
    <div className="max-w-sm">
      <SectionCard title="Dados do negócio" size="compact">
        <p className="text-sm text-muted-foreground">Nome, endereço e telefone.</p>
      </SectionCard>
    </div>
  ),
};
