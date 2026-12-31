import * as React from 'react';
import { cn } from '@/shared/utils/cn';

export type BrandedButtonVariant = 'primary' | 'secondary';

export type BrandedButtonProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'style'> & {
  /** `primary` follows the tenant's button style; `secondary` is the outlined way back. */
  readonly variant?: BrandedButtonVariant;
};

const VARIANT_CLASS: Record<BrandedButtonVariant, string> = {
  primary: 'border-2 px-8 py-3 font-semibold hover:bg-[var(--ba-btn-hover-bg)] hover:opacity-90',
  secondary: 'border px-6 py-3 hover:opacity-80',
};

const VARIANT_STYLE: Record<BrandedButtonVariant, React.CSSProperties> = {
  primary: {
    backgroundColor: 'var(--ba-btn-bg)',
    color: 'var(--ba-btn-text)',
    borderColor: 'var(--ba-btn-border)',
    borderRadius: 'var(--ba-btn-radius, var(--ba-radius))',
  },
  secondary: {
    color: 'var(--ba-text)',
    borderColor: 'var(--ba-secondary)',
    borderRadius: 'var(--ba-btn-radius, var(--ba-radius))',
  },
};

/** The button of the tenant-branded pages. A caller passes layout classes, never a colour. */
export const BrandedButton = React.forwardRef<HTMLButtonElement, BrandedButtonProps>(
  ({ variant = 'primary', type = 'button', className, ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      {...props}
      className={cn(
        'cursor-pointer transition-all motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-40',
        VARIANT_CLASS[variant],
        className,
      )}
      style={VARIANT_STYLE[variant]}
    />
  ),
);
BrandedButton.displayName = 'BrandedButton';
