import { FIELD_INVALID_CLASS, FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { cn } from '@/shared/utils/cn';
import type { IdentityFieldWiring } from '../hooks/useBillingIdentityForm';
import type { IdentityField } from '../model/identity-form';

interface BillingIdentityFieldProps {
  readonly id: string;
  // The form field it edits: the key of its error and of its focus registration.
  readonly name: IdentityField;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly wiring: IdentityFieldWiring;
  readonly type?: 'text' | 'email';
  readonly placeholder?: string;
  readonly maxLength?: number;
  // A line under the input while it has no error (the error replaces it).
  readonly hint?: string;
  readonly hintTestId?: string;
  readonly className?: string;
}

// A labelled text input of the identity form: the label, the input, the error under it and the aria
// wiring from `useFormFeedback` (invalid, described by its message, focusable by the form).
export function BillingIdentityField({
  id,
  name,
  label,
  value,
  onChange,
  wiring,
  type = 'text',
  placeholder,
  maxLength,
  hint,
  hintTestId,
  className,
}: BillingIdentityFieldProps): React.JSX.Element {
  const { fieldProps, fieldErrors, fieldErrorId } = wiring;
  const error = fieldErrors[name];
  const hintId = `${id}-hint`;
  const props = fieldProps(name);

  return (
    <div className={className}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        data-testid={id}
        type={type}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        {...props}
        aria-describedby={props['aria-describedby'] ?? (hint ? hintId : undefined)}
        className={cn(error && FIELD_INVALID_CLASS)}
      />
      {hint && !error && (
        <p id={hintId} data-testid={hintTestId} className="mt-1.5 text-[0.8125rem] text-gray-500">
          {hint}
        </p>
      )}
      <FieldFeedback id={fieldErrorId(name)}>{error}</FieldFeedback>
    </div>
  );
}
