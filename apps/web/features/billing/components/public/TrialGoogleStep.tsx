'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { buildSignupGoogleOAuthUrl } from '@/features/auth/google-oauth';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';

interface TrialGoogleStepProps {
  // The signup session ended mid-flow (the final `POST` answered `401`): said before the button.
  readonly sessionExpired?: boolean;
}

// Step 2 (prototype `03`): the visitor signs in with Google. There is no Turnstile here: the check
// runs once, on the final `POST`, so a token never has to survive the full-page Google redirect. The
// button is a link to the signup OAuth route through the same-origin gateway, with no tenant and no
// `returnTo`.
export function TrialGoogleStep({
  sessionExpired = false,
}: TrialGoogleStepProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial');
  return (
    <div data-testid="trial-google-step">
      <p className="mb-2 text-[0.8125rem] opacity-70">{t('steps.google')}</p>
      <h1 className="mb-2 text-2xl font-bold">{t('google.title')}</h1>
      {sessionExpired && (
        <div className="mb-4">
          <BrandedFeedbackMessage
            testId="trial-session-expired"
            title={t('google.sessionExpired')}
          />
        </div>
      )}
      <p className="mb-6 leading-relaxed opacity-70">{t('google.body')}</p>
      <div className="flex justify-center">
        <a
          href={buildSignupGoogleOAuthUrl()}
          data-testid="trial-google-button"
          className="flex min-h-12 w-full max-w-80 items-center justify-center gap-3 border px-6 py-3 font-semibold no-underline"
          style={{
            borderColor: 'var(--ba-field-border)',
            borderRadius: 'var(--ba-radius)',
            color: 'var(--ba-text)',
          }}
        >
          <GoogleMark />
          {t('google.button')}
        </a>
      </div>
      <p className="mt-4 text-center text-[0.8125rem] opacity-70">{t('google.terms')}</p>
      <p className="mt-2 text-center text-[0.8125rem]">
        <Link href="/ikaro-trial" style={{ color: 'var(--ba-primary)' }}>
          {t('google.backToDetails')}
        </Link>
      </p>
    </div>
  );
}

function GoogleMark(): React.JSX.Element {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
