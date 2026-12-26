import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';

interface TypedSlugFieldProps {
  // Also the field's `data-testid`; the hint, the notice and the message derive their element ids from it.
  readonly id: string;
  readonly submittingTestId: string;
  readonly errorTestId: string;
  readonly title: string;
  // The sentence that names the slug to type (already rendered, with the slug in bold).
  readonly prompt: React.ReactNode;
  readonly hint: string;
  readonly mismatchText: string;
  readonly submittingText: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  // Read-only while the request runs.
  readonly disabled: boolean;
  // Something is typed and it does not match the slug: the field message shows, the button stays blocked.
  readonly mismatch: boolean;
}

// The id of the one line that is on screen: the error, the pending notice or the hint.
function describedByOf(id: string, mismatch: boolean, pending: boolean): string {
  if (mismatch) return `${id}-error`;
  return pending ? `${id}-submitting` : `${id}-hint`;
}

// The typed confirmation of a destructive page (the manager's discard, the operator's delete): the
// person types the address of the account. The message under the field is a field message (no ARIA
// role); the failure of the call is the action pane's.
export function TypedSlugField({
  id,
  submittingTestId,
  errorTestId,
  title,
  prompt,
  hint,
  mismatchText,
  submittingText,
  value,
  onChange,
  disabled,
  mismatch,
}: Readonly<TypedSlugFieldProps>): React.JSX.Element {
  return (
    <div className="space-y-1.5 border-t border-gray-100 pt-4">
      <Label htmlFor={id}>{title}</Label>
      <p className="mb-1.5 text-sm text-gray-700">{prompt}</p>
      <Input
        aria-required="true"
        id={id}
        data-testid={id}
        value={value}
        readOnly={disabled}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={mismatch ? true : undefined}
        aria-describedby={describedByOf(id, mismatch, disabled)}
        onChange={(event) => onChange(event.target.value)}
      />
      {disabled && (
        <p
          id={`${id}-submitting`}
          className="text-[0.8125rem] text-gray-500"
          data-testid={submittingTestId}
        >
          {submittingText}
        </p>
      )}
      {!mismatch && !disabled && (
        <p id={`${id}-hint`} className="text-[0.8125rem] text-gray-500">
          {hint}
        </p>
      )}
      <FieldFeedback id={`${id}-error`} testId={errorTestId}>
        {mismatch ? mismatchText : undefined}
      </FieldFeedback>
    </div>
  );
}
