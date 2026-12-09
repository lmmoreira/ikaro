import { Badge, type BadgeProps, type BadgeTone } from '@/shared/components/ui/badge';
import { cn } from '@/shared/utils/cn';

interface TopbarStatusBadgeProps extends Omit<BadgeProps, 'variant' | 'children'> {
  readonly label: string;
  readonly tone: BadgeTone;
}

// The one place a status badge is drawn at the right of the dashboard topbar. A page hands the
// topbar a label it has already translated and a tone; the size and shape live here, once.
export function TopbarStatusBadge({
  label,
  tone,
  className,
  ...rest
}: TopbarStatusBadgeProps): React.JSX.Element {
  return (
    <Badge
      data-testid="topbar-status-badge"
      {...rest}
      variant={tone}
      className={cn('shrink-0 px-3.5 py-2 text-[0.875rem] font-semibold', className)}
    >
      {label}
    </Badge>
  );
}
