import * as React from 'react';
import { Checkbox, type CheckboxProps } from '@/shared/components/ui/checkbox';
import { cn } from '@/shared/utils/cn';

export interface CheckboxFieldProps extends Omit<CheckboxProps, 'children'> {
  // The text of the option, already translated. With `srOnlyLabel` it is only the accessible name.
  readonly label: React.ReactNode;
  // A second, quieter line under the label.
  readonly hint?: React.ReactNode;
  // Something drawn at the row's end, for example a count.
  readonly trailing?: React.ReactNode;
  // 'inline' (default) is a plain row in a form; 'menu' is a padded row with a hover fill, for a
  // list of options in a menu or sheet.
  readonly variant?: 'inline' | 'menu';
  // The mark alone, with the label text read by assistive technology: the row is a 24 px label
  // target around the mark (a checkbox in a card or table row whose text is elsewhere).
  readonly srOnlyLabel?: boolean;
  readonly rowClassName?: string;
}

const ROW = {
  inline: 'flex min-h-6 items-center gap-2 text-sm',
  menu: 'flex min-h-6 items-center gap-3 rounded-xl px-2 py-2 text-sm font-medium transition-colors has-[input:enabled]:cursor-pointer has-[input:enabled]:hover:bg-surface-panel',
} as const;

// The labelled option row of a checkbox: the whole `<label>` is the tap target (WCAG 2.5.8), the
// native input keeps its ref, name, value and events. Same idea as `ui/switch-field`, for a native
// checkbox. The mark stays 16 px (`ui/checkbox`).
export const CheckboxField = React.forwardRef<HTMLInputElement, CheckboxFieldProps>(
  (
    { label, hint, trailing, variant = 'inline', srOnlyLabel = false, rowClassName, ...props },
    ref,
  ) => {
    const labelId = React.useId();
    const hintId = React.useId();
    const trailingId = React.useId();
    if (srOnlyLabel) {
      return (
        <label
          className={cn(
            'inline-flex size-6 shrink-0 cursor-pointer items-center justify-center',
            rowClassName,
          )}
        >
          <Checkbox ref={ref} {...props} />
          <span className="sr-only">{label}</span>
        </label>
      );
    }
    return (
      <label
        className={cn(ROW[variant], 'group has-[input:disabled]:cursor-not-allowed', rowClassName)}
      >
        <Checkbox
          ref={ref}
          {...props}
          // The name is the label text alone; the hint and the trailing value describe it.
          aria-labelledby={props['aria-labelledby'] ?? (props['aria-label'] ? undefined : labelId)}
          aria-describedby={
            [
              props['aria-describedby'],
              hint ? hintId : undefined,
              trailing == null ? undefined : trailingId,
            ]
              .filter(Boolean)
              .join(' ') || undefined
          }
        />
        <span className="min-w-0 flex-1 group-has-[input:disabled]:opacity-50">
          <span id={labelId} className="block text-foreground">
            {label}
          </span>
          {hint ? (
            <span id={hintId} className="block text-sm text-muted-foreground">
              {hint}
            </span>
          ) : null}
        </span>
        {trailing == null ? null : (
          <span
            id={trailingId}
            className="text-[0.6875rem] font-bold text-muted-foreground group-has-[input:disabled]:opacity-50"
          >
            {trailing}
          </span>
        )}
      </label>
    );
  },
);
CheckboxField.displayName = 'CheckboxField';
