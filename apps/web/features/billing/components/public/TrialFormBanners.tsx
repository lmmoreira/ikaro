'use client';

import { useTranslations } from 'next-intl';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import type { TrialFormPhase } from '../../hooks/useTrialSignupForm';

interface TrialFormBannersProps {
  // The form's own error message (a submit refused before it was sent).
  readonly error: string | null;
  readonly phase: TrialFormPhase;
  readonly waitSeconds: number;
  // Closes the "could not finish" message so the visitor can submit again.
  readonly onDismiss: () => void;
  // The owner tenant's booking page, from a server-only value; `null` hides the link.
  readonly talkToUsHref: string | null;
}

// What the signup form says above its fields (prototype `04c`, `04e`, `04f`): the submit error, the
// trial refusal that names both possible causes, the rate-limit wait and the "could not finish" notice.
export function TrialFormBanners({
  error,
  phase,
  waitSeconds,
  onDismiss,
  talkToUsHref,
}: TrialFormBannersProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.form');
  return (
    <>
      {error && (
        <div className="mb-5">
          <BrandedFeedbackMessage testId="trial-form-banner" title={error} focusOnMount />
        </div>
      )}
      {phase === 'rate-limited' && (
        <div className="mb-5">
          <BrandedFeedbackMessage testId="trial-rate-limited" title={t('rateLimited.title')}>
            {waitSeconds > 0
              ? t('rateLimited.body', { seconds: waitSeconds })
              : t('rateLimited.bodyGeneric')}
          </BrandedFeedbackMessage>
        </div>
      )}
      {phase === 'trial-unavailable' && (
        <div className="mb-5">
          <BrandedFeedbackMessage testId="trial-unavailable" title={t('trialUnavailable.title')}>
            {t('trialUnavailable.body')}
            {talkToUsHref && (
              <>
                {' '}
                {t('trialUnavailable.ifCorrect')}{' '}
                <a href={talkToUsHref} style={{ color: 'inherit', fontWeight: 600 }}>
                  {t('trialUnavailable.contactUs')}
                </a>
                .
              </>
            )}
          </BrandedFeedbackMessage>
        </div>
      )}
      {phase === 'failed' && (
        <div className="mb-5">
          <BrandedFeedbackMessage
            testId="trial-failed"
            title={t('failed.title')}
            onRetry={onDismiss}
            retryLabel={t('failed.retry')}
          >
            {t('failed.body')}
            {talkToUsHref && (
              <>
                {' '}
                {t('failed.persists')}{' '}
                <a href={talkToUsHref} style={{ color: 'inherit', fontWeight: 600 }}>
                  {t('failed.contactUs')}
                </a>
                .
              </>
            )}
          </BrandedFeedbackMessage>
        </div>
      )}
    </>
  );
}
