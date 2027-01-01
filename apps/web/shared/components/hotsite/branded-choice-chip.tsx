import * as React from 'react';
import { cn } from '@/shared/utils/cn';
import { brandedSurfaceStyle } from './branded-surface-style';

export type BrandedChoiceChipProps = Omit<
  React.ComponentPropsWithoutRef<'button'>,
  'style' | 'aria-pressed'
> & {
  readonly selected?: boolean;
};

// Selected swaps the accent derived to read over the secondary colour with that colour itself, so
// both states keep a readable pair on any tenant palette.
const SELECTED_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--ba-secondary-accent, var(--ba-secondary-text))',
  borderColor: 'var(--ba-secondary-accent, var(--ba-secondary-text))',
  color: 'var(--ba-secondary)',
};

const UNSELECTED_STYLE: React.CSSProperties = {
  ...brandedSurfaceStyle,
  borderColor: 'var(--ba-field-border)',
};

/** One choice of a small set on a tenant-branded page: a filter, a day part, a way in. */
export const BrandedChoiceChip = React.forwardRef<HTMLButtonElement, BrandedChoiceChipProps>(
  ({ selected = false, type = 'button', className, ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      aria-pressed={selected}
      {...props}
      className={cn(
        'cursor-pointer border px-3 py-2 text-sm font-medium transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-40',
        className,
      )}
      style={{
        ...(selected ? SELECTED_STYLE : UNSELECTED_STYLE),
        borderRadius: 'var(--ba-radius)',
      }}
    />
  ),
);
BrandedChoiceChip.displayName = 'BrandedChoiceChip';
