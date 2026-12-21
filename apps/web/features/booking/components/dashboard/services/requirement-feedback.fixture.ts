import type { RequirementFeedback } from './ServiceRequirementBlock';

// The slice of useFormFeedback() the requirement rows read, for specs that render them alone.
export function requirementFeedback(
  fieldErrors: Readonly<Record<string, string>> = {},
): RequirementFeedback {
  return {
    fieldErrors,
    fieldErrorId: (name) => `error-${name}`,
    fieldProps: (name) => ({
      ref: () => undefined,
      'aria-invalid': fieldErrors[name] ? (true as const) : undefined,
      'aria-describedby': fieldErrors[name] ? `error-${name}` : undefined,
    }),
  };
}
