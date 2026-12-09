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
        // Borderless tinted chips. The first four carry a fixed meaning; `yellow`, `red`, `slate`
        // and `violet` are the colours of a status map (a booking's status) that no meaning above
        // covers. A status chip names its tone (`BadgeTone`) instead of passing its own `className`.
        neutral: 'border-0 bg-gray-100 text-gray-600',
        info: 'border-0 bg-blue-100 text-blue-800',
        success: 'border-0 bg-green-100 text-green-800',
        warning: 'border-0 bg-orange-100 text-orange-800',
        yellow: 'border-0 bg-yellow-100 text-yellow-800',
        red: 'border-0 bg-red-100 text-red-800',
        slate: 'border-0 bg-slate-100 text-slate-600',
        violet: 'border-0 bg-violet-100 text-violet-800',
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
  | 'destructive';

export type BadgeProps = Readonly<
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof badgeVariants>
>;

export function Badge({ className, variant, size, ...props }: BadgeProps): React.JSX.Element {
  return <div className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}
