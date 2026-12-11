import { FIELD_INVALID_CLASS, FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { cn } from '@/shared/utils/cn';

interface ConfigTextFieldProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly placeholder?: string;
  // The three below are opt-in, for a field that states its limit: a hint under the input, a
  // `value.length/max` counter, and a field error that replaces the hint. No `maxLength` is set,
  // so a value pasted over the limit stays visible with its message instead of being cut.
  readonly hint?: string;
  readonly maxLength?: number;
  readonly error?: string;
  readonly onChange: (value: string) => void;
}

export function ConfigTextField({
  id,
  label,
  value,
  placeholder,
  hint,
  maxLength,
  error,
  onChange,
}: ConfigTextFieldProps): React.JSX.Element {
  const helpId = `${id}-help`;
  const showHelp = hint !== undefined || error !== undefined || maxLength !== undefined;

  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={showHelp ? helpId : undefined}
        className={cn(error && FIELD_INVALID_CLASS)}
        onChange={(event) => onChange(event.target.value)}
      />
      {showHelp && (
        <div id={helpId} className="mt-1.5 flex items-start justify-between gap-3">
          {error ? (
            <FieldFeedback id={`${id}-error`} testId={`${id}-error`}>
              {error}
            </FieldFeedback>
          ) : (
            <p className="text-[0.8125rem] text-gray-500">{hint}</p>
          )}
          {maxLength !== undefined && (
            <span
              className={cn('shrink-0 text-[0.8125rem]', error ? 'text-red-600' : 'text-gray-500')}
              data-testid="config-field-counter"
              data-field={id}
            >
              {value.length}/{maxLength}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
