import { useLocale, useTranslations } from 'next-intl';
import type { HotsiteModuleType } from '@ikaro/types';
import {
  TRIAL_SIGNUP_CTA_LIMITS,
  trialSignupCtaIssues,
  type TrialSignupCtaIssue,
} from '@/features/platform/hotsite/trial-signup-cta-issues';
import { isModuleDataApplicable } from '@/features/platform/hotsite/module-data-applicable';

function valuesFor(issue: TrialSignupCtaIssue): { max?: number } {
  return issue.field === 'presentation' ? {} : { max: TRIAL_SIGNUP_CTA_LIMITS[issue.field] };
}

// Why "Aplicar" is blocked for the open module, in words for the action pane, or null when it is
// not. Only the module types whose panel shows field errors take part. The gate is
// isModuleDataApplicable, the very check the commit runs, so Apply is never enabled for a buffer
// the commit would refuse; the issues only say why, and a refusal with none still gets a message.
export function useApplyBlockedMessage(
  type: HotsiteModuleType | undefined,
  localData: Record<string, unknown> | undefined,
): string | null {
  const t = useTranslations('dashboard.hotsitePage.layout.panels.trialSignupCta');
  const locale = useLocale();
  if (type !== 'TRIAL_SIGNUP_CTA' || !localData || isModuleDataApplicable(type, localData)) {
    return null;
  }

  const reasons = trialSignupCtaIssues(localData).map((issue) =>
    t(`applyIssues.${issue.field}.${issue.reason}`, valuesFor(issue)),
  );
  return t('applyBlocked', {
    issues: new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(
      reasons.length > 0 ? reasons : [t('applyIssues.other')],
    ),
  });
}
