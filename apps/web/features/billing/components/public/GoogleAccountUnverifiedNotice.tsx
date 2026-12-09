'use client';

import { useTranslations } from 'next-intl';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { TrialActionRow, TrialButton, TrialPageFrame } from './TrialPageFrame';

interface GoogleAccountUnverifiedNoticeProps {
  readonly brandName: string;
  readonly homeHref: string;
}

// `/ikaro-trial/conta-nao-verificada`: where the signup OAuth callback sends a visitor whose Google
// account has no verified email. The retry goes back to the Google step (a different account, or the
// same one once verified); nothing was created.
export function GoogleAccountUnverifiedNotice({
  brandName,
  homeHref,
}: GoogleAccountUnverifiedNoticeProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.unverified');
  return (
    <TrialPageFrame brandName={brandName} homeHref={homeHref}>
      <h1 className="mb-4 text-2xl font-bold">{t('title')}</h1>
      <BrandedFeedbackMessage testId="trial-unverified-notice" title={t('noticeTitle')}>
        {t('noticeBody')}
      </BrandedFeedbackMessage>
      <TrialActionRow>
        <TrialButton testId="trial-unverified-retry" href="/ikaro-trial/entrar">
          {t('retry')}
        </TrialButton>
        <TrialButton testId="trial-unverified-back" variant="secondary" href="/ikaro-trial">
          {t('back')}
        </TrialButton>
      </TrialActionRow>
    </TrialPageFrame>
  );
}
