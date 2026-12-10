import { BrandedFieldFeedback } from '@/shared/components/hotsite/branded-field-feedback';
import { BrandedInput } from '@/shared/components/hotsite/branded-input';

interface FieldBinding {
  readonly ref?: React.Ref<HTMLInputElement>;
  readonly 'aria-invalid'?: true;
  readonly 'aria-describedby'?: string;
}

interface TrialTextFieldProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange?: (value: string) => void;
  readonly onBlur?: () => void;
  readonly error?: string;
  readonly errorId?: string;
  // Focus registration and the invalid attributes from the form's feedback hook.
  readonly binding?: FieldBinding;
  readonly hint?: string;
  readonly placeholder?: string;
  readonly readOnly?: boolean;
  readonly disabled?: boolean;
  readonly maxLength?: number;
  readonly autoComplete?: string;
  readonly inputMode?: 'text' | 'numeric';
}

// A labelled input of the signup form: the label, the branded input, the hint while there is no
// error, and the error under it (a field message has no role: the form's banner is the alert).
export function TrialTextField({
  id,
  label,
  value,
  onChange,
  onBlur,
  error,
  errorId,
  binding,
  hint,
  placeholder,
  readOnly,
  disabled,
  maxLength,
  autoComplete = 'off',
  inputMode,
}: TrialTextFieldProps): React.JSX.Element {
  return (
    <div className="mb-5">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      <BrandedInput
        id={id}
        data-testid={id}
        value={value}
        placeholder={placeholder}
        readOnly={readOnly}
        disabled={disabled}
        maxLength={maxLength}
        autoComplete={autoComplete}
        inputMode={inputMode}
        invalid={Boolean(error)}
        className="w-full px-3.5 py-2.5"
        onChange={(event) => onChange?.(event.target.value)}
        onBlur={onBlur}
        {...binding}
      />
      {error && errorId ? (
        <BrandedFieldFeedback id={errorId}>{error}</BrandedFieldFeedback>
      ) : (
        hint && <p className="mt-1.5 text-[0.8125rem] opacity-70">{hint}</p>
      )}
    </div>
  );
}
