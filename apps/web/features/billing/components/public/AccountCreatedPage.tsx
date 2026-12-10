'use client';

import { useTranslations } from 'next-intl';
import { buildGoogleOAuthUrl } from '@/features/auth/google-oauth';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { BrandedPanel } from '@/shared/components/hotsite/branded-panel';
import {
  useResendInvitation,
  type ResendInvitation,
  type ResendOutcome,
} from '../../hooks/useResendInvitation';
import { TrialButton, TrialPageFrame } from './TrialPageFrame';

interface AccountCreatedPageProps {
  readonly brandName: string;
  readonly homeHref: string;
  // The public slug the form appended to `nextPath`; absent when the visitor arrived without it
  // (a reload of a trimmed URL), and then the page asks for no tenant and never guesses one.
  readonly tenantSlug?: string;
  readonly talkToUsHref: string | null;
}

const NOTICE_KEY: Readonly<Record<Exclude<ResendOutcome['kind'], 'idle'>, string>> = {
  sent: 'sent',
  pending: 'pending',
  'already-active': 'alreadyActive',
  unauthorized: 'unauthorized',
  'rate-limited': 'rateLimited',
  failed: 'failed',
};

function ResendNotice({ outcome }: { readonly outcome: ResendOutcome }): React.JSX.Element | null {
  const t = useTranslations('hotsite.ikaroTrial.created.resend');
  if (outcome.kind === 'idle') return null;
  const key = NOTICE_KEY[outcome.kind];
  return (
    <div className="mb-3 text-left">
      <BrandedFeedbackMessage
        testId={`trial-resend-${outcome.kind}`}
        variant={outcome.kind === 'sent' || outcome.kind === 'already-active' ? 'success' : 'error'}
        title={t(`${key}Title`)}
      >
        {t(`${key}Body`)}
      </BrandedFeedbackMessage>
    </div>
  );
}

function ResendCard({
  resend: invitation,
}: {
  readonly resend: ResendInvitation;
}): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.created.resend');
  const { outcome, isPending, cooldownSeconds, resend } = invitation;
  return (
    <BrandedPanel className="mb-5 p-5 text-center" testId="trial-resend-card">
      <p className="mb-1.5 font-bold">{t('title')}</p>
      <p className="mb-3 text-sm">{t('body')}</p>
      <ResendNotice outcome={outcome} />
      <div className="flex justify-center">
        <TrialButton
          variant="secondary"
          testId="trial-resend"
          disabled={isPending || cooldownSeconds > 0}
          onClick={resend}
        >
          {isPending ? t('sending') : t('button')}
        </TrialButton>
      </div>
      {cooldownSeconds > 0 && (
        <p className="mt-2 text-[0.8125rem]" data-testid="trial-resend-cooldown">
          {t('cooldown', { seconds: cooldownSeconds })}
        </p>
      )}
    </BrandedPanel>
  );
}

// The one-click Google sign-in needs the first manager to exist, which only the resend answer says
// (`ready: true`). Until then the slot links to the dashboard login of this tenant, which works the
// same once the email has been opened. The login page needs the tenant: without `?tenantSlug=` it
// only says to come in through the company's own site, so a visitor who arrived with no tenant gets
// no sign-in card at all (the email is the way in).
function SignInCard({
  tenantSlug,
  ready,
}: {
  readonly tenantSlug?: string;
  readonly ready: boolean;
}): React.JSX.Element | null {
  const t = useTranslations('hotsite.ikaroTrial.created');
  if (!tenantSlug) return null;
  const oneClick = ready;
  const group = oneClick ? 'confirmed' : 'dashboardLogin';
  return (
    <BrandedPanel className="mb-5 p-5 text-center" testId="trial-sign-in-card">
      <p className="mb-1.5 font-bold">{t(`${group}.title`)}</p>
      <p className="mb-3 text-sm">{t(`${group}.body`)}</p>
      <div className="flex justify-center">
        <TrialButton
          testId={oneClick ? 'trial-google-sign-in' : 'trial-dashboard-login'}
          href={
            oneClick
              ? buildGoogleOAuthUrl({ tenantSlug, type: 'staff' })
              : `/dashboard/login?tenantSlug=${encodeURIComponent(tenantSlug)}`
          }
          external
        >
          {t(`${group}.button`)}
        </TrialButton>
      </div>
    </BrandedPanel>
  );
}

// `/ikaro-trial/account-created` (prototype `05`): the account exists and the first manager gets an
// invitation email. There is no dashboard button and no polling: the visitor opens the email, or
// asks for it again.
export function AccountCreatedPage({
  brandName,
  homeHref,
  tenantSlug,
  talkToUsHref,
}: AccountCreatedPageProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.created');
  const resend = useResendInvitation();
  return (
    <TrialPageFrame brandName={brandName} homeHref={homeHref}>
      <div className="mb-5">
        <BrandedFeedbackMessage variant="success" testId="trial-created" title={t('title')}>
          {t('body')}
        </BrandedFeedbackMessage>
      </div>
      <BrandedPanel className="mb-5 p-5">
        <p className="mb-1.5 font-bold">{t('next.title')}</p>
        <p className="text-sm">{t('next.body')}</p>
      </BrandedPanel>
      <ResendCard resend={resend} />
      <SignInCard tenantSlug={tenantSlug} ready={resend.ready} />
      {talkToUsHref && (
        <p className="text-center text-[0.8125rem] opacity-80">
          {t('help')}{' '}
          <a href={talkToUsHref} style={{ color: 'var(--ba-primary)' }}>
            {t('contactUs')}
          </a>
        </p>
      )}
    </TrialPageFrame>
  );
}
