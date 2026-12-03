'use client';

import { useTranslations } from 'next-intl';
import { Notice } from '@/shared/components/ui/notice';

// Placeholder for the platform owner's TRIAL_SIGNUP_CTA module (UC-131): M26-S26 ships the contract
// and the owner rule, M26-S34 ships the real settings panel and replaces this one. It exists
// because MODULE_CONFIG_PANELS is a non-partial Record, and because an owner can already save the
// module through the API, so its row (and a Configure that opens this) can exist before S34.
export function TrialSignupCtaConfigPanel(): React.JSX.Element {
  const t = useTranslations('dashboard.hotsitePage.layout.panels.trialSignupCta');

  return (
    <Notice variant="info" title={t('unavailableTitle')} testId="trial-signup-cta-unavailable">
      {t('unavailableBody')}
    </Notice>
  );
}
