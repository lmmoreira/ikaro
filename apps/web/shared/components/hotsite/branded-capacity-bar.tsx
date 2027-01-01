import type React from 'react';
import { cn } from '@/shared/utils/cn';

interface BrandedCapacityBarProps {
  readonly reserved: number;
  readonly capacity: number;
  /** The words that say how full it is; the bar itself is decoration. */
  readonly label: string;
  readonly className?: string;
  readonly testId?: string;
}

/** How full a session is, on a tenant-branded page: a sentence with a bar under it. */
export function BrandedCapacityBar({
  reserved,
  capacity,
  label,
  className,
  testId,
}: BrandedCapacityBarProps): React.JSX.Element {
  const filled = capacity > 0 ? Math.min(Math.max(reserved / capacity, 0), 1) : 0;
  return (
    <div className={cn('grid gap-1', className)} data-testid={testId}>
      <span className="text-xs font-medium">{label}</span>
      <span
        aria-hidden="true"
        className="block h-1.5 overflow-hidden rounded-full border"
        style={{
          backgroundColor: 'var(--ba-background)',
          borderColor: 'var(--ba-field-border)',
        }}
      >
        <span
          className="block h-full"
          style={{
            width: `${Math.round(filled * 100)}%`,
            backgroundColor: 'var(--ba-secondary-accent, var(--ba-primary))',
          }}
        />
      </span>
    </div>
  );
}
