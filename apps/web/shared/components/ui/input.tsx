import * as React from 'react';
import { FIELD_ARIA_INVALID_CLASS } from '@/shared/components/ui/field-feedback';
import { cn } from '@/shared/utils/cn';

export type InputProps = React.ComponentPropsWithoutRef<'input'>;

// Same look as `ui/textarea`, on the semantic tokens only (`app/globals.css`).
export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm placeholder:text-subtle-foreground focus:border-ring focus:outline-hidden focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        FIELD_ARIA_INVALID_CLASS,
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
