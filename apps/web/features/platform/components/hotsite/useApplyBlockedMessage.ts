import { useLocale, useTranslations } from 'next-intl';
import type { HotsiteModuleType } from '@ikaro/types';
import {
  TRIAL_SIGNUP_CTA_LIMITS,
  trialSignupCtaIssues,
} from '@/features/platform/hotsite/trial-signup-cta-issues';

// Why "Aplicar" is blocked for the open module, in words for the action pane, or null when it is
// not. Only the module types whose panel shows field errors take part: the shared schema decides
// (isModuleDataApplicable refuses the same buffer), this only says why.
export function useApplyBlockedMessage(
  type: HotsiteModuleType | undefined,
  localData: Record<string, unknown> | undefined,
): string | null {
  const t = useTranslations('dashboard.hotsitePage.layout.panels.trialSignupCta');
  const locale = useLocale();
  if (type !== 'TRIAL_SIGNUP_CTA' || !localData) return null;

  const issues = trialSignupCtaIssues(localData);
  if (issues.length === 0) return null;

  const reasons = issues.map((issue) =>
    t(`applyIssues.${issue.field}.${issue.reason}`, { max: TRIAL_SIGNUP_CTA_LIMITS[issue.field] }),
  );
  return t('applyBlocked', {
    issues: new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(reasons),
  });
}
