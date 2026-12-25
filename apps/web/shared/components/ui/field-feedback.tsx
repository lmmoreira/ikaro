// The one invalid look of a form field: border, tint and ring on the destructive tokens. A field
// that can carry `aria-invalid` (Input, Textarea, NativeSelect, the Select trigger, FileDropzone)
// gets it from `FIELD_ARIA_INVALID_CLASS`; a caller sets `aria-invalid` and passes nothing else.
// `FIELD_INVALID_CLASS` is only for a target that cannot carry `aria-invalid` (a popover trigger
// button, a card label); its imports are pinned by `catalog.spec.tsx`.
export const FIELD_INVALID_CLASS = 'border-destructive bg-destructive-tint ring-1 ring-destructive';
export const FIELD_ARIA_INVALID_CLASS =
  'aria-[invalid=true]:border-destructive aria-[invalid=true]:bg-destructive-tint aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-destructive';

interface FieldFeedbackProps {
  readonly id: string;
  readonly testId?: string;
  readonly children?: React.ReactNode;
}

export function FieldFeedback({
  id,
  testId,
  children,
}: FieldFeedbackProps): React.JSX.Element | null {
  if (!children) return null;

  return (
    <p
      id={id}
      data-testid={testId}
      className="mt-1.5 text-[0.8125rem] font-medium text-destructive"
    >
      {children}
    </p>
  );
}
