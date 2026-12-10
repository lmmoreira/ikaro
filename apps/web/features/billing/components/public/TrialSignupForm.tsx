'use client';

import { useTranslations } from 'next-intl';
import type { SignupSessionResponse } from '@ikaro/types';
import { buildSignupGoogleOAuthUrl } from '@/features/auth/google-oauth';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { BrandedFieldFeedback } from '@/shared/components/hotsite/branded-field-feedback';
import { BrandedPanel } from '@/shared/components/hotsite/branded-panel';
import { BrandedSelect } from '@/shared/components/hotsite/branded-select';
import { TurnstileWidget } from '@/shared/components/hotsite/TurnstileWidget';
import { Checkbox } from '@/shared/components/ui/checkbox';
import { getPublicEnv } from '@/shared/lib/runtime-env/public-env';
import { useTrialSignupForm } from '../../hooks/useTrialSignupForm';
import { BUSINESS_NAME_MAX_LENGTH, SIGNUP_COUNTRY_CODE } from '../../model/trial-signup-form';
import { SlugField } from './SlugField';
import { TrialAlreadyUsedNotice } from './TrialAlreadyUsedNotice';
import { TrialGoogleStep } from './TrialGoogleStep';
import { TrialActionRow, TrialButton } from './TrialPageFrame';
import { TrialTextField } from './TrialTextField';

interface TrialSignupFormProps {
  readonly session: SignupSessionResponse;
  readonly talkToUsHref: string | null;
}

type Form = ReturnType<typeof useTrialSignupForm>;

// The host the new site will live under (`ikaro.app`), from the public site origin.
function siteHost(): string {
  try {
    return new URL(getPublicEnv('NEXT_PUBLIC_SITE_URL')).host;
  } catch {
    return '';
  }
}

function GoogleAccountCard({
  session,
}: {
  readonly session: SignupSessionResponse;
}): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.form');
  return (
    <div className="mb-5" data-testid="trial-google-account">
      <span className="mb-1.5 block text-sm font-semibold">{t('googleAccount')}</span>
      <BrandedPanel className="flex items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold" data-testid="trial-session-name">
            {session.name}
          </p>
          <p className="truncate text-[0.8125rem]" data-testid="trial-session-email">
            {session.email}
          </p>
        </div>
        <span className="text-xs font-semibold">{t('verified')}</span>
      </BrandedPanel>
      <p className="mt-1.5 text-[0.8125rem] opacity-70">
        {t('notYou')}{' '}
        <a href={buildSignupGoogleOAuthUrl()} style={{ color: 'var(--ba-primary)' }}>
          {t('useOtherAccount')}
        </a>
      </p>
    </div>
  );
}

// The renderer `t.rich` calls for a tag of the Terms sentence: a link to the hosted text of the version
// the session names. Built here, outside the component that uses it, so it is not redefined on every render.
function legalLink(path: 'terms' | 'privacy', termsVersion: string) {
  const href = `/ikaro-trial/${path}?v=${encodeURIComponent(termsVersion)}`;
  return function LegalLink(chunks: React.ReactNode): React.JSX.Element {
    return (
      <a href={href} target="_blank" rel="noopener" style={{ color: 'var(--ba-primary)' }}>
        {chunks}
      </a>
    );
  };
}

function TermsField({
  form,
  termsVersion,
}: {
  readonly form: Form;
  readonly termsVersion: string;
}): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.form');
  const { feedback, values } = form;
  return (
    <div className="mb-5">
      <label className="flex items-start gap-2.5 text-sm leading-snug">
        <Checkbox
          data-testid="trial-terms"
          className="mt-0.5"
          checked={values.termsAccepted}
          onChange={(event) => form.onTermsChange(event.target.checked)}
          {...feedback.fieldProps('terms')}
        />
        <span>
          {t.rich('terms', {
            terms: legalLink('terms', termsVersion),
            privacy: legalLink('privacy', termsVersion),
          })}
        </span>
      </label>
      <BrandedFieldFeedback id={feedback.fieldErrorId('terms')}>
        {feedback.fieldErrors.terms}
      </BrandedFieldFeedback>
    </div>
  );
}

function TurnstileBlock({ form }: { readonly form: Form }): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.form.turnstile');
  const { gate } = form;
  if (gate.failed) {
    return (
      <div className="mb-5">
        <BrandedFeedbackMessage
          testId="trial-turnstile-failed"
          title={t('failedTitle')}
          onRetry={gate.retry}
          retryLabel={t('retry')}
        >
          {t('failedBody')}
        </BrandedFeedbackMessage>
      </div>
    );
  }
  return (
    <div
      className="mb-5 flex items-center gap-3 border border-dashed p-4"
      style={{ borderRadius: 'var(--ba-radius)', borderColor: 'var(--ba-secondary)' }}
    >
      <TurnstileWidget
        key={gate.key}
        siteKey={getPublicEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY')}
        onVerify={gate.onVerify}
        onExpire={gate.onExpire}
        onError={gate.onFail}
        onLoadTimeout={gate.onFail}
      />
      <p className="text-sm font-semibold" data-testid="trial-turnstile-status">
        {gate.token ? t('verified') : t('pending')}
      </p>
    </div>
  );
}

function FormBanners({
  form,
  talkToUsHref,
}: {
  readonly form: Form;
  readonly talkToUsHref: string | null;
}): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.form');
  const { feedback, phase, waitSeconds } = form;
  return (
    <>
      {feedback.error && (
        <div className="mb-5">
          <BrandedFeedbackMessage testId="trial-form-banner" title={feedback.error} focusOnMount />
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
      {phase === 'failed' && (
        <div className="mb-5">
          <BrandedFeedbackMessage
            testId="trial-failed"
            title={t('failed.title')}
            onRetry={form.dismiss}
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

function CountryField(): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial.form.country');
  return (
    <div className="mb-5">
      <label htmlFor="trial-country" className="mb-1.5 block text-sm font-semibold">
        {t('label')}
      </label>
      <BrandedSelect
        id="trial-country"
        data-testid="trial-country"
        value={SIGNUP_COUNTRY_CODE}
        className="w-full px-3.5 py-2.5"
        onChange={() => undefined}
      >
        <option value={SIGNUP_COUNTRY_CODE}>{t('brazil')}</option>
      </BrandedSelect>
      <p className="mt-1.5 text-[0.8125rem] opacity-70">{t('hint')}</p>
    </div>
  );
}

// Step 3 (prototype `04`–`04f`): the business data. The Google identity is read-only and never sent;
// the backend judges the slug, the tax id, the Terms version and the trial rule, and the form only
// shows what it answers. A refusal that replaces the form (an expired session, a trial that cannot
// start) is its own screen.
export function TrialSignupForm({
  session,
  talkToUsHref,
}: TrialSignupFormProps): React.JSX.Element {
  const t = useTranslations('hotsite.ikaroTrial');
  const form = useTrialSignupForm({ termsVersion: session.termsVersion });
  const { feedback, values, phase, gate, slug } = form;

  if (phase === 'session-expired') return <TrialGoogleStep sessionExpired />;
  if (phase === 'trial-unavailable') return <TrialAlreadyUsedNotice talkToUsHref={talkToUsHref} />;

  const waiting = phase === 'rate-limited' && form.waitSeconds > 0;
  let submitLabel = t('form.submit');
  if (phase === 'submitting') submitLabel = t('form.submitting');
  else if (waiting) submitLabel = t('form.wait', { seconds: form.waitSeconds });
  return (
    <form
      noValidate
      data-testid="trial-signup-form"
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit();
      }}
    >
      <fieldset disabled={phase === 'submitting'} className="border-0 p-0">
        <p className="mb-2 text-[0.8125rem] opacity-70">{t('steps.form')}</p>
        <h1 className="mb-2 text-2xl font-bold">{t('form.title')}</h1>
        <p className="mb-6 leading-relaxed opacity-70">{t('form.subtitle')}</p>
        <FormBanners form={form} talkToUsHref={talkToUsHref} />
        <GoogleAccountCard session={session} />
        <TrialTextField
          id="trial-business-name"
          label={t('form.businessName.label')}
          value={values.businessName}
          onChange={form.onBusinessNameChange}
          onBlur={form.onBusinessNameBlur}
          error={feedback.fieldErrors.businessName}
          errorId={feedback.fieldErrorId('businessName')}
          binding={feedback.fieldProps('businessName')}
          autoComplete="organization"
          maxLength={BUSINESS_NAME_MAX_LENGTH}
        />
        <SlugField
          value={values.slug}
          onChange={form.onSlugChange}
          availability={slug}
          host={siteHost()}
          error={feedback.fieldErrors.slug}
          errorId={feedback.fieldErrorId('slug')}
          binding={feedback.fieldProps('slug')}
          onSuggestion={form.chooseSlug}
        />
        <CountryField />
        <TrialTextField
          id="trial-tax-id"
          label={t('form.taxId.label')}
          value={values.taxId}
          onChange={form.onTaxIdChange}
          error={feedback.fieldErrors.taxId}
          errorId={feedback.fieldErrorId('taxId')}
          binding={feedback.fieldProps('taxId')}
          placeholder={t('form.taxId.placeholder')}
          hint={`${t('form.taxId.hint')} ${t('form.taxId.why')}`}
          maxLength={18}
        />
        <TermsField form={form} termsVersion={session.termsVersion} />
        <TurnstileBlock form={form} />
        <TrialActionRow>
          <TrialButton
            type="submit"
            testId="trial-submit"
            disabled={phase === 'submitting' || waiting || gate.token === null}
          >
            {submitLabel}
          </TrialButton>
          <TrialButton testId="trial-form-back" variant="secondary" href="/ikaro-trial">
            {t('form.back')}
          </TrialButton>
        </TrialActionRow>
      </fieldset>
    </form>
  );
}
