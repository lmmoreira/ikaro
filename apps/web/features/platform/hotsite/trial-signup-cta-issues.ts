import { HotsiteModulePresentationSchema, TrialSignupCtaModuleDataSchema } from '@ikaro/types';
import { splitPresentation } from './module-presentation';

export type TrialSignupCtaTextField = 'title' | 'subtitle' | 'ctaLabel';
export type TrialSignupCtaIssue =
  | { readonly field: TrialSignupCtaTextField; readonly reason: 'empty' | 'tooLong' }
  | { readonly field: 'presentation'; readonly reason: 'invalid' };

// The limits the schema enforces (packages/types/src/hotsite-schemas.ts), shown in the counters and
// messages; the spec pins each one against the schema at its boundary.
export const TRIAL_SIGNUP_CTA_LIMITS: Readonly<Record<TrialSignupCtaTextField, number>> = {
  title: 80,
  subtitle: 200,
  ctaLabel: 30,
};

const TEXT_FIELDS: ReadonlySet<string> = new Set<TrialSignupCtaTextField>([
  'title',
  'subtitle',
  'ctaLabel',
]);

// What is wrong with a TRIAL_SIGNUP_CTA buffer, read from the shared schemas so the panel's field
// messages, both hosts' disabled Apply and the save path can never disagree about a limit.
// `localData` is the panel's buffer: its sibling `presentation` (a half-typed custom colour makes
// it invalid) is checked on its own, apart from the module data.
export function trialSignupCtaIssues(
  localData: Record<string, unknown>,
): readonly TrialSignupCtaIssue[] {
  const { data, presentation } = splitPresentation(localData);
  const issues = new Map<TrialSignupCtaTextField, 'empty' | 'tooLong'>();
  const result = TrialSignupCtaModuleDataSchema.safeParse(data);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = String(issue.path[0]);
      if (!TEXT_FIELDS.has(field)) continue;
      issues.set(field as TrialSignupCtaTextField, issue.code === 'too_big' ? 'tooLong' : 'empty');
    }
  }

  const found: TrialSignupCtaIssue[] = [...issues].map(([field, reason]) => ({ field, reason }));
  if (
    presentation !== undefined &&
    !HotsiteModulePresentationSchema.safeParse(presentation).success
  ) {
    found.push({ field: 'presentation', reason: 'invalid' });
  }
  return found;
}
