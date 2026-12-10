import { SignupErrorCode, isValidCnpj, isValidCpf } from '@ikaro/types';
import { ApiError, AuthError, extractProblemDetailShape } from '@/shared/lib/api/errors';
import type { CreateTenantSignupRequest } from '@/features/platform/api/signup';
import { normalizeTaxId } from './identity-form';

// The signup form (UC-127): its values, the request they become and where each refusal lands. Pure
// functions only; the hook and the components hold no rule.
//
// The web checks presence and the tax id's check digits, so a typo shows on the field before the
// Turnstile and the submit. The digits are the one copy in `@ikaro/types` that the backend `TaxId`
// value object also uses, which stays the authority: its refusal still lands on the field. The slug
// policy, the Terms version and the trial rule are the backend's alone: their refusals come back as
// codes and are mapped to a field or a state here, and the translated text is the errors catalogue's.

// Self-signup is Brazil-only until M28 (`SIGNUP_SUPPORTED_COUNTRIES`, UC-127 A7); the selector offers
// Brasil and nothing else, and the backend refuses any other country.
export const SIGNUP_COUNTRY_CODE = 'BR';

// The longest business name the BFF accepts. A UX limit on the input only: a longer value would come
// back as a 400 with no code to land on a field, so the input stops it before it is sent.
export const BUSINESS_NAME_MAX_LENGTH = 120;

export type TrialFormField = 'businessName' | 'slug' | 'taxId' | 'terms';

export interface TrialFormValues {
  readonly businessName: string;
  readonly slug: string;
  // As masked on screen; punctuation is dropped when the request is built.
  readonly taxId: string;
  readonly termsAccepted: boolean;
}

export type TrialFormMessageKey =
  'businessNameRequired' | 'slugRequired' | 'taxIdRequired' | 'taxIdInvalid' | 'termsRequired';

export type TrialFormErrors = Partial<Record<TrialFormField, TrialFormMessageKey>>;

export function emptyTrialFormValues(): TrialFormValues {
  return { businessName: '', slug: '', taxId: '', termsAccepted: false };
}

// The tax id is Brazilian (CPF or CNPJ) until M28: a value with other check digits is refused on the
// field. A blank value is not "invalid" here: it is the required message, and only on submit.
export function taxIdCheckKey(taxId: string): 'taxIdInvalid' | null {
  const stored = normalizeTaxId(taxId);
  if (stored === '') return null;
  return isValidCpf(stored) || isValidCnpj(stored) ? null : 'taxIdInvalid';
}

// What is refused before anything is sent: a field left empty, a tax id whose check digits fail and
// the unchecked Terms.
export function validateTrialForm(values: TrialFormValues): TrialFormErrors {
  const errors: TrialFormErrors = {};
  if (values.businessName.trim() === '') errors.businessName = 'businessNameRequired';
  if (values.slug.trim() === '') errors.slug = 'slugRequired';
  if (normalizeTaxId(values.taxId) === '') errors.taxId = 'taxIdRequired';
  else {
    const invalid = taxIdCheckKey(values.taxId);
    if (invalid) errors.taxId = invalid;
  }
  if (!values.termsAccepted) errors.terms = 'termsRequired';
  return errors;
}

export interface SignupRequestContext {
  // The session's version: the web keeps no copy of the current one.
  readonly termsVersion: string;
  readonly turnstileToken: string;
}

// The email and name are the session's and never travel; the tax id goes without punctuation.
export function buildSignupRequest(
  values: TrialFormValues,
  context: SignupRequestContext,
): CreateTenantSignupRequest {
  return {
    businessName: values.businessName.trim(),
    slug: values.slug.trim(),
    countryCode: SIGNUP_COUNTRY_CODE,
    taxId: normalizeTaxId(values.taxId),
    acceptedTermsVersion: context.termsVersion,
    turnstileToken: context.turnstileToken,
  };
}

// Where a refused or failed signup `POST` lands (states `04b`–`04f`, `03b`).
export type SignupFailure =
  | { readonly kind: 'field'; readonly field: TrialFormField; readonly code: string }
  | { readonly kind: 'rate-limited'; readonly retryAfterSeconds?: number }
  | { readonly kind: 'trial-unavailable' }
  | { readonly kind: 'turnstile' }
  | { readonly kind: 'session-expired' }
  // A 5xx, a timeout or a network failure: the outcome is unknown, so nothing says the account was
  // not created.
  | { readonly kind: 'failed' };

const FIELD_OF_CODE: Readonly<Record<string, TrialFormField>> = {
  [SignupErrorCode.SLUG_INVALID]: 'slug',
  [SignupErrorCode.SLUG_RESERVED]: 'slug',
  [SignupErrorCode.SLUG_TAKEN]: 'slug',
  [SignupErrorCode.TAX_ID_INVALID]: 'taxId',
  [SignupErrorCode.TAX_ID_REQUIRED]: 'taxId',
  [SignupErrorCode.TERMS_NOT_ACCEPTED]: 'terms',
};

export function classifySignupFailure(error: unknown): SignupFailure {
  if (error instanceof AuthError) return { kind: 'session-expired' };
  const code = extractProblemDetailShape(error)?.code;
  if (
    code === SignupErrorCode.RATE_LIMITED ||
    (error instanceof ApiError && error.status === 429)
  ) {
    return {
      kind: 'rate-limited',
      retryAfterSeconds: error instanceof ApiError ? error.retryAfterSeconds : undefined,
    };
  }
  if (code === SignupErrorCode.TURNSTILE_FAILED) return { kind: 'turnstile' };
  if (code === SignupErrorCode.TRIAL_NOT_AVAILABLE) return { kind: 'trial-unavailable' };
  const field = code ? FIELD_OF_CODE[code] : undefined;
  if (code && field) return { kind: 'field', field, code };
  return { kind: 'failed' };
}

// The account-created page's address: the API's `nextPath` plus the public slug, so the page can offer
// the one-click Google sign-in (no email in the URL, nothing in storage). `nextPath` comes from our own
// BFF, but it is navigated to, so anything that is not a same-origin path (an absolute URL, a
// protocol-relative `//host`) falls back to the known page instead of leaving the site.
const ACCOUNT_CREATED_PATH = '/ikaro-trial/account-created';

const PLACEHOLDER_ORIGIN = 'https://same-origin.invalid';

// Resolved against a placeholder origin the way the router will: a path that resolves anywhere else
// (`//host`, `/\\host`, a tab inside the leading slashes, an absolute URL) is not same-origin.
function sameOriginPath(nextPath: string): URL | null {
  if (!nextPath.startsWith('/')) return null;
  try {
    const url = new URL(nextPath, PLACEHOLDER_ORIGIN);
    return url.origin === PLACEHOLDER_ORIGIN ? url : null;
  } catch {
    return null;
  }
}

export function buildAccountCreatedHref(nextPath: string, tenantSlug: string): string {
  const url = sameOriginPath(nextPath) ?? new URL(ACCOUNT_CREATED_PATH, PLACEHOLDER_ORIGIN);
  url.searchParams.set('tenant', tenantSlug);
  return `${url.pathname}${url.search}`;
}
