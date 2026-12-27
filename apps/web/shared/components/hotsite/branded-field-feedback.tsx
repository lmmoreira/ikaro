import { BRANDED_FEEDBACK_SURFACE, BRANDED_FIELD_MESSAGE_COLOR } from './branded-feedback-palette';

/**
 * Outline for an invalid input on the public hotsite; a fixed red, readable on any tenant palette.
 * The red is written out (it is Tailwind's red-600) instead of read from the theme palette, so a
 * change to the engine's palette can never recolour a tenant's form; `branded-field-feedback.spec.tsx`
 * pins the two together.
 */
export const BRANDED_FIELD_INVALID_CLASS =
  'border-[oklch(57.7%_0.245_27.325)] ring-1 ring-[oklch(57.7%_0.245_27.325)]';

interface BrandedFieldFeedbackProps {
  readonly id: string;
  readonly children?: React.ReactNode;
}

export function BrandedFieldFeedback({
  id,
  children,
}: BrandedFieldFeedbackProps): React.JSX.Element | null {
  if (!children) return null;

  return (
    <p
      id={id}
      className="mt-1.5 inline-block rounded px-1.5 text-[0.8125rem] font-medium"
      style={{
        color: BRANDED_FIELD_MESSAGE_COLOR,
        backgroundColor: BRANDED_FEEDBACK_SURFACE,
        fontFamily: 'var(--ba-body-font)',
      }}
    >
      {children}
    </p>
  );
}
