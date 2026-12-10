import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { SignupErrorCode } from '@ikaro/types';
import { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import { resolveErrorMessage } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import {
  buildAccountCreatedHref,
  buildSignupRequest,
  classifySignupFailure,
  emptyTrialFormValues,
  taxIdCheckKey,
  validateTrialForm,
  type SignupFailure,
  type TrialFormValues,
} from '../model/trial-signup-form';
import { slugFromName } from '../model/slug-suggestions';
import { maskTaxId } from '../model/tax-id-mask';
import { useCreateTenantSignup } from './useCreateTenantSignup';
import { useCountdown } from './useCountdown';
import { slugAvailabilityKey, useSlugAvailability } from './useSlugAvailability';

// What the form shows besides its fields (states `04d`–`04f`, `03b`, `03c`).
export type TrialFormPhase =
  'idle' | 'submitting' | 'rate-limited' | 'trial-unavailable' | 'failed' | 'session-expired';

type Feedback = ReturnType<typeof useFormFeedback>;
type Translator = ReturnType<typeof useTranslations>;

// The Turnstile token is single-use: every failed submit, an expiry and an error remount the widget
// (the `key`) for a fresh one, and the submit stays disabled until a token exists. A widget that
// never loads or errors is the `03b` failure state, with a retry that remounts it.
function useTurnstileGate() {
  const [token, setToken] = useState<string | null>(null);
  const [key, setKey] = useState(0);
  const [failed, setFailed] = useState(false);

  const remount = (): void => {
    setToken(null);
    setKey((current) => current + 1);
  };

  return {
    token,
    key,
    failed,
    remount,
    retry: (): void => {
      setFailed(false);
      remount();
    },
    onVerify: (verified: string): void => {
      setToken(verified);
      setFailed(false);
    },
    onExpire: (): void => setToken(null),
    onFail: (): void => {
      setToken(null);
      setFailed(true);
    },
  };
}

type TurnstileGate = ReturnType<typeof useTurnstileGate>;

function useTrialFormValues(feedback: Feedback, onEdited: () => void) {
  const [values, setValues] = useState<TrialFormValues>(emptyTrialFormValues());
  // Once the visitor has typed or picked an address, leaving the name never overwrites it; an empty
  // address is "not chosen" again, so it follows the name.
  const [slugChosen, setSlugChosen] = useState(false);
  // The tax id's check digits are judged once the visitor has left the field, then follow what is typed.
  const [taxIdLeft, setTaxIdLeft] = useState(false);
  const set = <K extends keyof TrialFormValues>(key: K) =>
    feedback.edit((value: TrialFormValues[K]) => {
      onEdited();
      setValues((current) => ({ ...current, [key]: value }));
    });
  const setSlug = set('slug');

  return {
    values,
    onBusinessNameChange: set('businessName'),
    // Leaving the business name proposes the address from it (the availability check then judges it).
    // It only sets the value: it is not an edit of the form, so it must not close the messages and
    // field errors a submit just showed (a submit that moves the focus off this field blurs it).
    onBusinessNameBlur: (): void => {
      if (slugChosen) return;
      const proposed = slugFromName(values.businessName);
      setValues((current) =>
        current.slug === proposed ? current : { ...current, slug: proposed },
      );
    },
    onSlugChange: (value: string): void => {
      setSlugChosen(value !== '');
      setSlug(value.toLowerCase());
    },
    onTaxIdChange: (value: string): void => set('taxId')(maskTaxId(value)),
    onTaxIdBlur: (): void => setTaxIdLeft(true),
    // The message key for a tax id whose check digits fail, shown under the field without being a
    // submit error (it neither moves the focus nor closes the other messages).
    taxIdCheck: taxIdLeft ? taxIdCheckKey(values.taxId) : null,
    onTermsChange: set('termsAccepted'),
  };
}

function showFailure(
  failure: SignupFailure,
  feedback: Feedback,
  locale: ReturnType<typeof useResolvedLocale>,
  t: Translator,
): TrialFormPhase {
  switch (failure.kind) {
    case 'field':
      feedback.setError(t('fixFields'));
      feedback.setFieldErrors({ [failure.field]: resolveErrorMessage(failure.code, locale) });
      return 'idle';
    case 'rate-limited':
      return 'rate-limited';
    case 'trial-unavailable':
      // The form stays, with the data the visitor typed: the refusal names both possible causes and
      // marks the tax id, the one thing they can check.
      feedback.setFieldErrors({ taxId: t('trialUnavailable.taxId') });
      return 'trial-unavailable';
    case 'session-expired':
      return 'session-expired';
    case 'turnstile':
      return 'idle';
    case 'failed':
      return 'failed';
  }
}

// A slug the backend refused on submit (taken since the live check, or reserved) is now known to be
// unavailable: recording it as the check's answer lets the field offer the same free alternatives it
// offers when the live check finds the slug taken (UC-127 A1), instead of a bare error.
function rememberRefusedSlug(
  queryClient: ReturnType<typeof useQueryClient>,
  slug: string,
  failure: SignupFailure,
): void {
  if (failure.kind !== 'field' || failure.field !== 'slug') return;
  if (failure.code === SignupErrorCode.SLUG_INVALID) return;
  const status = failure.code === SignupErrorCode.SLUG_RESERVED ? 'reserved' : 'taken';
  queryClient.setQueryData(slugAvailabilityKey(slug.trim()), { status });
}

interface SubmitDeps {
  readonly values: TrialFormValues;
  readonly termsVersion: string;
  readonly gate: TurnstileGate;
  readonly feedback: Feedback;
  readonly setPhase: (phase: TrialFormPhase) => void;
  readonly startWait: (seconds: number) => void;
}

function useSubmitSignup(deps: SubmitDeps) {
  const t = useTranslations('hotsite.ikaroTrial.form');
  const locale = useResolvedLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const mutation = useCreateTenantSignup();
  const { values, termsVersion, gate, feedback, setPhase, startWait } = deps;

  return async (): Promise<void> => {
    const errors = validateTrialForm(values);
    if (Object.keys(errors).length > 0) {
      feedback.setError(t('fixFields'));
      feedback.setFieldErrors(
        Object.fromEntries(
          Object.entries(errors).map(([field, key]) => [field, t(`errors.${key}`)]),
        ),
      );
      return;
    }
    if (!gate.token) return;
    setPhase('submitting');
    feedback.clear();
    try {
      const created = await mutation.mutateAsync(
        buildSignupRequest(values, { termsVersion, turnstileToken: gate.token }),
      );
      router.push(buildAccountCreatedHref(created.nextPath, created.tenantSlug));
    } catch (error) {
      const failure = classifySignupFailure(error);
      rememberRefusedSlug(queryClient, values.slug, failure);
      if (failure.kind === 'rate-limited' && failure.retryAfterSeconds) {
        startWait(failure.retryAfterSeconds);
      }
      setPhase(showFailure(failure, feedback, locale, t));
      if (failure.kind === 'turnstile') gate.onFail();
      else gate.remount();
    }
  };
}

export function useTrialSignupForm({ termsVersion }: { readonly termsVersion: string }) {
  const feedback = useFormFeedback();
  const [phase, setPhase] = useState<TrialFormPhase>('idle');
  const wait = useCountdown();
  const gate = useTurnstileGate();
  // Editing a field closes a failure message, but never the rate-limit wait: that is the server's.
  const fields = useTrialFormValues(feedback, () =>
    setPhase((current) => (current === 'rate-limited' ? current : 'idle')),
  );
  const slug = useSlugAvailability(fields.values.slug);
  const submit = useSubmitSignup({
    values: fields.values,
    termsVersion,
    gate,
    feedback,
    setPhase,
    startWait: wait.start,
  });

  return {
    ...fields,
    feedback,
    phase,
    waitSeconds: wait.seconds,
    gate,
    slug,
    submit,
    // Closes the "could not finish" message so the visitor can submit again (with a fresh token).
    dismiss: (): void => setPhase('idle'),
    // Sets the slug to a suggestion the backend reported free.
    chooseSlug: (value: string): void => fields.onSlugChange(value),
  };
}
