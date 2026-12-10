'use client';

import { useTranslations } from 'next-intl';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { useSignupSession } from '../../hooks/useSignupSession';
import { TrialAlreadyUsedNotice } from './TrialAlreadyUsedNotice';
import { TrialGoogleStep } from './TrialGoogleStep';
import { TrialPageFrame } from './TrialPageFrame';
import { TrialSignupForm } from './TrialSignupForm';

interface TrialEntryFlowProps {
  readonly brandName: string;
  readonly homeHref: string;
  readonly talkToUsHref: string | null;
}

function SessionStep({
  talkToUsHref,
}: {
  readonly talkToUsHref: string | null;
}): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.google');
  const session = useSignupSession();
  switch (session.status) {
    case 'loading':
      return (
        <p className="opacity-70" aria-busy="true" data-testid="trial-session-loading">
          {t('loading')}
        </p>
      );
    case 'google':
      return <TrialGoogleStep />;
    case 'error':
      return (
        <BrandedFeedbackMessage
          testId="trial-session-error"
          title={t('error.title')}
          onRetry={session.retry}
          retryLabel={t('error.retry')}
        >
          {t('error.body')}
        </BrandedFeedbackMessage>
      );
    case 'ready':
      return session.session.trialAvailable ? (
        <TrialSignupForm session={session.session} talkToUsHref={talkToUsHref} />
      ) : (
        <TrialAlreadyUsedNotice
          existingTenantSlug={session.session.existingTenantSlug}
          email={session.session.email}
          talkToUsHref={talkToUsHref}
        />
      );
  }
}

// `/ikaro-trial/signup` (UC-127): one page for steps 2 and 3, decided by the signup session. No
// session (a `401`) is the Google step; a session is the form, or the "trial already used" notice
// when the trial rule says so. A failed read (anything but a `401`) is a retry state, never the
// Google step: sending a signed-in visitor through a second sign-in for our own fault would be wrong.
export function TrialEntryFlow({
  brandName,
  homeHref,
  talkToUsHref,
}: TrialEntryFlowProps): React.JSX.Element {
  return (
    <TrialPageFrame brandName={brandName} homeHref={homeHref}>
      <SessionStep talkToUsHref={talkToUsHref} />
    </TrialPageFrame>
  );
}
