import { describe, expect, it } from 'vitest';
import { ApiError, AuthError, ForbiddenError } from '@/shared/lib/api/errors';
import {
  buildAccountCreatedHref,
  buildSignupRequest,
  classifySignupFailure,
  emptyTrialFormValues,
  taxIdCheckKey,
  validateTrialForm,
  type TrialFormValues,
} from './trial-signup-form';

const filled: TrialFormValues = {
  businessName: '  Lavacar BeloAuto ',
  slug: ' lavacar-beloauto ',
  taxId: '11.222.333/0001-81',
  termsAccepted: true,
};

describe('validateTrialForm', () => {
  it('has no error for a complete form', () => {
    expect(validateTrialForm(filled)).toEqual({});
  });

  it('asks for every empty field and the Terms', () => {
    expect(validateTrialForm(emptyTrialFormValues())).toEqual({
      businessName: 'businessNameRequired',
      slug: 'slugRequired',
      taxId: 'taxIdRequired',
      terms: 'termsRequired',
    });
  });

  it('blocks an unchecked Terms box on its own', () => {
    expect(validateTrialForm({ ...filled, termsAccepted: false })).toEqual({
      terms: 'termsRequired',
    });
  });

  it('treats a tax id of only punctuation as empty', () => {
    expect(validateTrialForm({ ...filled, taxId: '..-/' })).toEqual({ taxId: 'taxIdRequired' });
  });

  it('refuses a CPF or CNPJ whose check digits fail, with the same rule the backend applies', () => {
    expect(validateTrialForm({ ...filled, taxId: '111.111.111-11' })).toEqual({
      taxId: 'taxIdInvalid',
    });
    expect(validateTrialForm({ ...filled, taxId: '11.222.333/0001-82' })).toEqual({
      taxId: 'taxIdInvalid',
    });
  });

  it('accepts a valid CPF, a valid CNPJ and an alphanumeric CNPJ', () => {
    for (const taxId of ['529.982.247-25', '11.222.333/0001-81', '12.ABC.345/01DE-35']) {
      expect(validateTrialForm({ ...filled, taxId })).toEqual({});
    }
  });
});

describe('taxIdCheckKey', () => {
  it('is null while the field is empty: that is the required message, and only on submit', () => {
    expect(taxIdCheckKey('')).toBeNull();
    expect(taxIdCheckKey('..-/')).toBeNull();
  });

  it('is null for a valid tax id and names the refusal for any other', () => {
    expect(taxIdCheckKey('529.982.247-25')).toBeNull();
    expect(taxIdCheckKey('529.982.247-26')).toBe('taxIdInvalid');
    expect(taxIdCheckKey('123')).toBe('taxIdInvalid');
  });
});

describe('buildSignupRequest', () => {
  const context = { termsVersion: '2030-01', turnstileToken: 'tok' };

  it('sends the session terms version, the token, Brazil and the trimmed fields', () => {
    expect(buildSignupRequest(filled, context)).toEqual({
      businessName: 'Lavacar BeloAuto',
      slug: 'lavacar-beloauto',
      countryCode: 'BR',
      taxId: '11222333000181',
      acceptedTermsVersion: '2030-01',
      turnstileToken: 'tok',
    });
  });

  it('keeps the letters of an alphanumeric CNPJ and drops only the punctuation', () => {
    const request = buildSignupRequest({ ...filled, taxId: '12.abc.345/01de-35' }, context);

    expect(request.taxId).toBe('12ABC34501DE35');
  });

  it('never carries the visitor email or name', () => {
    expect(Object.keys(buildSignupRequest(filled, context)).sort()).toEqual([
      'acceptedTermsVersion',
      'businessName',
      'countryCode',
      'slug',
      'taxId',
      'turnstileToken',
    ]);
  });
});

describe('classifySignupFailure', () => {
  const problem = (status: number, code: string, retryAfter?: number) =>
    new ApiError(status, 'x', { code }, retryAfter);

  it.each([
    ['SIGNUP_SLUG_TAKEN', 'slug'],
    ['SIGNUP_SLUG_RESERVED', 'slug'],
    ['SIGNUP_SLUG_INVALID', 'slug'],
    ['SIGNUP_TAX_ID_INVALID', 'taxId'],
    ['SIGNUP_TAX_ID_REQUIRED', 'taxId'],
    ['SIGNUP_TERMS_NOT_ACCEPTED', 'terms'],
  ])('lands %s on its field', (code, field) => {
    expect(classifySignupFailure(problem(422, code))).toEqual({ kind: 'field', field, code });
  });

  it('reads a 429 as rate limited and carries the Retry-After seconds', () => {
    expect(classifySignupFailure(problem(429, 'SIGNUP_RATE_LIMITED', 30))).toEqual({
      kind: 'rate-limited',
      retryAfterSeconds: 30,
    });
  });

  it('reads a bare 429 without a code as rate limited, with no countdown', () => {
    expect(classifySignupFailure(new ApiError(429, 'slow down'))).toEqual({
      kind: 'rate-limited',
      retryAfterSeconds: undefined,
    });
  });

  it('reads the trial refusal as its own state, with nothing about another tenant', () => {
    expect(classifySignupFailure(problem(409, 'SIGNUP_TRIAL_NOT_AVAILABLE'))).toEqual({
      kind: 'trial-unavailable',
    });
  });

  it('reads a failed Turnstile verification as the widget state', () => {
    expect(classifySignupFailure(problem(400, 'SIGNUP_TURNSTILE_FAILED'))).toEqual({
      kind: 'turnstile',
    });
  });

  it('reads a 401 as an expired signup session', () => {
    expect(classifySignupFailure(new AuthError('no session'))).toEqual({
      kind: 'session-expired',
    });
  });

  it.each([
    ['a 5xx', new ApiError(500, 'Internal server error')],
    ['a timeout or network failure', new ApiError(0, 'timeout of 0ms exceeded')],
    ['an unknown code', problem(422, 'SOMETHING_ELSE')],
    ['a 403', new ForbiddenError('no')],
    ['a plain error', new Error('boom')],
  ])('reads %s as a failure with an unknown outcome', (_label, error) => {
    expect(classifySignupFailure(error)).toEqual({ kind: 'failed' });
  });
});

describe('buildAccountCreatedHref', () => {
  it('appends the public slug and nothing else', () => {
    expect(buildAccountCreatedHref('/ikaro-trial/account-created', 'lavacar-beloauto')).toBe(
      '/ikaro-trial/account-created?tenant=lavacar-beloauto',
    );
  });

  it.each([
    ['an absolute URL', 'https://evil.example/x'],
    ['a protocol-relative URL', '//evil.example/x'],
    ['a backslash path', '/\\evil.example'],
    ['a relative path', 'account-created'],
    ['a tab inside the slashes', '/\t/evil.example'],
    ['an empty path', ''],
  ])('never navigates off the site for %s', (_label, nextPath) => {
    expect(buildAccountCreatedHref(nextPath, 'lavacar')).toBe(
      '/ikaro-trial/account-created?tenant=lavacar',
    );
  });

  it('replaces a tenant parameter already in nextPath instead of adding a second query', () => {
    expect(buildAccountCreatedHref('/ikaro-trial/account-created?tenant=x', 'lavacar')).toBe(
      '/ikaro-trial/account-created?tenant=lavacar',
    );
  });

  it('encodes the slug it appends', () => {
    expect(buildAccountCreatedHref('/ikaro-trial/account-created', 'a&b=c')).toBe(
      '/ikaro-trial/account-created?tenant=a%26b%3Dc',
    );
  });
});
