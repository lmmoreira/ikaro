import { type VariantProps, cva } from 'class-variance-authority';
import { cn } from '@/shared/utils/cn';

export const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        destructive: 'border-transparent bg-destructive text-destructive-foreground',
        outline: 'text-foreground',
        // Borderless tinted chips. The first four carry a fixed meaning; `yellow`, `red`, `slate`,
        // `violet`, `teal` and `amber` are the colours of a status or kind map (a booking's status,
        // a recurrence, a guest) that no meaning above covers. A chip names its tone (`BadgeTone`)
        // instead of passing its own `className`; the colours are the `--tone-*` tokens.
        neutral: 'border-0 bg-muted text-muted-foreground',
        info: 'border-0 bg-tone-blue-tint text-tone-blue-ink',
        success: 'border-0 bg-tone-green-tint text-tone-green-ink',
        warning: 'border-0 bg-tone-orange-tint text-tone-orange-ink',
        yellow: 'border-0 bg-tone-yellow-tint text-tone-yellow-ink',
        red: 'border-0 bg-tone-red-tint text-tone-red-ink',
        slate: 'border-0 bg-tone-slate-tint text-tone-slate-ink',
        violet: 'border-0 bg-tone-violet-tint text-tone-violet-ink',
        teal: 'border-0 bg-tone-teal-tint text-tone-teal-ink',
        amber: 'border-0 bg-tone-amber-tint text-tone-amber-ink',
        // Bordered soft chips (a service card's flags): a wash fill, an edge and the tone's ink.
        'soft-violet': 'border-tone-violet-edge bg-tone-violet-wash text-tone-violet-ink',
        'soft-blue': 'border-tone-blue-edge bg-tone-blue-wash text-tone-blue-ink',
        'soft-amber': 'border-tone-amber-edge bg-tone-amber-wash text-tone-amber-ink',
      },
      size: {
        default: '',
        sm: 'text-[0.6875rem]',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

// The variants a status chip may name: the tinted chips above plus the solid `destructive`.
export type BadgeTone =
  | 'neutral'
  | 'info'
  | 'success'
  | 'warning'
  | 'yellow'
  | 'red'
  | 'slate'
  | 'violet'
  | 'teal'
  | 'amber'
  | 'destructive';

export type BadgeProps = Readonly<
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof badgeVariants>
>;

export function Badge({ className, variant, size, ...props }: BadgeProps): React.JSX.Element {
  return <div className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}
