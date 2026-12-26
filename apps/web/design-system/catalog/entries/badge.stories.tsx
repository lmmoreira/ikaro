import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Badge } from '@/shared/components/ui/badge';
import { BADGE_SIZES, BADGE_VARIANTS } from './badge.entry';
import { entry } from './badge.entry';

const meta = {
  title: 'Components/Badge',
  component: Badge,
  parameters: { catalog: entry },
} satisfies Meta<typeof Badge>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const SOLID = ['default', 'secondary', 'destructive', 'outline'] as const;
const SOFT = ['soft-violet', 'soft-blue', 'soft-amber'] as const;
const TONES = BADGE_VARIANTS.filter(
  (variant) =>
    !(SOLID as readonly string[]).includes(variant) &&
    !(SOFT as readonly string[]).includes(variant),
);

export const Solid: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      {SOLID.map((variant) => (
        <Badge key={variant} variant={variant}>
          {variant}
        </Badge>
      ))}
    </div>
  ),
};

export const Tones: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      {TONES.map((variant) => (
        <Badge key={variant} variant={variant}>
          {variant}
        </Badge>
      ))}
    </div>
  ),
};

export const SoftChips: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="soft-violet">Busca no endereço</Badge>
      <Badge variant="soft-blue">Turma</Badge>
      <Badge variant="soft-amber">10 pontos</Badge>
    </div>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      {BADGE_SIZES.map((size) => (
        <Badge key={size} variant="info" size={size}>
          {size}
        </Badge>
      ))}
    </div>
  ),
};
