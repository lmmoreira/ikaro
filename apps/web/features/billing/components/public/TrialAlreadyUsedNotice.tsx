'use client';

import { useTranslations } from 'next-intl';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { TrialActionRow, TrialButton } from './TrialPageFrame';

interface TrialAlreadyUsedNoticeProps {
  // The Google account's own earlier tenant (`existingTenantSlug` of the session read). Absent for a
  // refusal that came from the tax id: nothing about another owner's tenant is ever offered.
  readonly existingTenantSlug?: string;
  readonly email?: string;
  // The owner tenant's booking page, from a server-only value; `null` hides the link.
  readonly talkToUsHref: string | null;
}

// Prototype `03c` / UC-127 A3: the trial rule refused this visitor. With an existing tenant of the
// same Google account the visitor can sign in to it; otherwise (a CPF/CNPJ match) the only way on is
// "fale com a gente". Discarding the unpaid trial (UC-141, M27-S20) needs a signed-in manager of that
// tenant, and the login has no return path, so the notice guides: sign in, open Assinatura, discard. It
// is shown only with the existing tenant of the same Google account, never for a tax-id match.
export function TrialAlreadyUsedNotice({
  existingTenantSlug,
  email,
  talkToUsHref,
}: TrialAlreadyUsedNoticeProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.alreadyUsed');
  const hasExisting = Boolean(existingTenantSlug);
  return (
    <div data-testid="trial-already-used">
      <h1 className="mb-4 text-2xl font-bold">{t('title')}</h1>
      <BrandedFeedbackMessage
        testId="trial-already-used-notice"
        title={hasExisting ? t('noticeTitle') : t('refusedTitle')}
      >
        {hasExisting ? t('noticeBody') : t('refusedBody')}
      </BrandedFeedbackMessage>
      {email && hasExisting && <p className="mt-4 opacity-70">{email}</p>}
      <TrialActionRow>
        {hasExisting && (
          <TrialButton
            testId="trial-sign-in-existing"
            href={`/dashboard/login?tenantSlug=${encodeURIComponent(existingTenantSlug ?? '')}`}
            external
          >
            {t('signInExisting')}
          </TrialButton>
        )}
        {talkToUsHref && (
          <TrialButton
            testId="trial-contact-us"
            variant={hasExisting ? 'secondary' : 'primary'}
            href={talkToUsHref}
          >
            {t('contactUs')}
          </TrialButton>
        )}
      </TrialActionRow>
      {hasExisting && (
        <p
          className="mt-3 text-center text-[0.8125rem] opacity-70"
          data-testid="trial-restart-hint"
        >
          {t('restartHint')}
        </p>
      )}
    </div>
  );
}
