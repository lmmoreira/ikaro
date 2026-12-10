import { TrialSignupCtaModuleDataSchema } from '@ikaro/types';
import { splitPresentation } from './module-presentation';

export type TrialSignupCtaField = 'title' | 'subtitle' | 'ctaLabel';
export type TrialSignupCtaIssueReason = 'empty' | 'tooLong';

export interface TrialSignupCtaIssue {
  readonly field: TrialSignupCtaField;
  readonly reason: TrialSignupCtaIssueReason;
}

// The limits the schema enforces (packages/types/src/hotsite-schemas.ts), shown in the counters and
// messages; the spec pins each one against the schema at its boundary.
export const TRIAL_SIGNUP_CTA_LIMITS: Readonly<Record<TrialSignupCtaField, number>> = {
  title: 80,
  subtitle: 200,
  ctaLabel: 30,
};

const FIELDS: ReadonlySet<string> = new Set<TrialSignupCtaField>(['title', 'subtitle', 'ctaLabel']);

// What is wrong with a TRIAL_SIGNUP_CTA buffer, read from the one shared schema so the panel's
// field messages, both hosts' disabled Apply and the save path can never disagree about a limit.
// `localData` is the panel's buffer, so a sibling `presentation` is set aside first.
export function trialSignupCtaIssues(
  localData: Record<string, unknown>,
): readonly TrialSignupCtaIssue[] {
  const result = TrialSignupCtaModuleDataSchema.safeParse(splitPresentation(localData).data);
  if (result.success) return [];

  const issues = new Map<TrialSignupCtaField, TrialSignupCtaIssueReason>();
  for (const issue of result.error.issues) {
    const field = String(issue.path[0]);
    if (!FIELDS.has(field)) continue;
    issues.set(field as TrialSignupCtaField, issue.code === 'too_big' ? 'tooLong' : 'empty');
  }
  return [...issues].map(([field, reason]) => ({ field, reason }));
}
