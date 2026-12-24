import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Plus } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import { entry } from './button.entry';
import { BUTTON_SIZES, BUTTON_VARIANTS } from './button.entry';

const meta = {
  title: 'Components/Button',
  component: Button,
  parameters: { catalog: entry },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: 'Salvar alterações' } };

export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      {BUTTON_VARIANTS.map((variant) => (
        <Button key={variant} variant={variant}>
          {variant}
        </Button>
      ))}
    </div>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      {BUTTON_SIZES.map((size) => (
        // The `inline` size is a text action inside a sentence (2.5.8 inline exception).
        <span key={size} data-catalog-inline={size === 'inline' ? '' : undefined}>
          <Button size={size} aria-label={size.startsWith('icon') ? size : undefined}>
            {size.startsWith('icon') ? <Plus aria-hidden className="h-4 w-4" /> : size}
          </Button>
        </span>
      ))}
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      {BUTTON_VARIANTS.map((variant) => (
        <Button key={variant} variant={variant} disabled>
          {variant}
        </Button>
      ))}
    </div>
  ),
};

export const AsLink: Story = {
  render: () => (
    <Button asChild variant="outline">
      <a href="#destino">Ver detalhes</a>
    </Button>
  ),
};

export const InlineTextAction: Story = {
  render: () => (
    <p data-catalog-inline="" className="text-sm">
      Não encontrou o serviço?{' '}
      <Button variant="link" size="inline">
        Cadastrar serviço
      </Button>
    </p>
  ),
};
