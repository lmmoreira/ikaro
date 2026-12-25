import * as React from 'react';
import type { InputProps } from '@/shared/components/ui/input';
import { cn } from '@/shared/utils/cn';

export interface NumberInputProps extends Omit<InputProps, 'type'> {
  // The unit the number is measured in, already translated ("min", "dias", "pts", a currency
  // symbol). Required so a numeric field cannot be drawn without one.
  readonly unit: string;
  // 'suffix' (default) sits after the number; 'prefix' before it, for a currency symbol.
  readonly unitPosition?: 'prefix' | 'suffix';
  // Width and placement of the field as a whole.
  readonly wrapperClassName?: string;
}

// A number input that shows its unit inside the field, so the user never has to guess whether a
// value is minutes, hours or days. The field is one bordered box: the unit and the borderless
// input are siblings in a flex row, so the digits never run under the unit and nothing is measured
// or computed. The box carries the field look (border, focus ring, invalid, disabled); `className`
// and `wrapperClassName` both style that box (size, placement, a surface override). A primitive
// imports no i18n: the caller passes the translated unit. Browser spin buttons are hidden because
// they have no room beside the unit.
export const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  (
    {
      unit,
      unitPosition = 'suffix',
      wrapperClassName,
      className,
      'aria-describedby': describedBy,
      ...props
    },
    ref,
  ) => {
    const unitId = React.useId();
    const isPrefix = unitPosition === 'prefix';
    const unitNode = (
      <span id={unitId} className="shrink-0 py-2 text-sm text-muted-foreground">
        {unit}
      </span>
    );

    return (
      // A press on the unit or the padding focuses the input, as a press on the old overlay did.
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- the input inside is the control; this only forwards a press on the unit or padding to it
      <div
        onMouseDown={(event) => {
          const input = event.currentTarget.querySelector('input');
          if (input && event.target !== input) {
            event.preventDefault();
            input.focus();
          }
        }}
        className={cn(
          'group flex w-full items-center gap-3 rounded-md border border-input bg-background px-3 shadow-sm focus-within:border-ring focus-within:outline-hidden focus-within:ring-1 focus-within:ring-ring has-[input:disabled]:cursor-not-allowed has-[input:disabled]:border-input/50 has-[input:read-only]:bg-muted has-[input[aria-invalid=true]]:border-destructive has-[input[aria-invalid=true]]:bg-destructive-tint has-[input[aria-invalid=true]]:ring-1 has-[input[aria-invalid=true]]:ring-destructive',
          wrapperClassName,
          className,
        )}
      >
        {isPrefix ? unitNode : null}
        <input
          ref={ref}
          type="number"
          aria-describedby={[describedBy, unitId].filter(Boolean).join(' ')}
          className="min-w-0 flex-1 appearance-none border-0 bg-transparent py-2 text-sm text-foreground outline-none placeholder:text-subtle-foreground disabled:cursor-not-allowed disabled:opacity-50 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          {...props}
        />
        {isPrefix ? null : unitNode}
      </div>
    );
  },
);
NumberInput.displayName = 'NumberInput';
