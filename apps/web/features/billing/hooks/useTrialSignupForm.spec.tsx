// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider, type AbstractIntlMessages } from 'next-intl';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ptBRMessages from '@ikaro/i18n/locales/pt-BR/web.json';
import { ApiError, AuthError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { useTrialSignupForm } from './useTrialSignupForm';

const createTenantSignup = vi.hoisted(() => vi.fn());
const getSlugAvailability = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());

vi.mock('@/features/platform/api/signup', () => ({ createTenantSignup, getSlugAvailability }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

function wrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <QueryClientProvider client={makeTestQueryClient()}>
      <NextIntlClientProvider locale="pt-BR" messages={ptBRMessages as AbstractIntlMessages}>
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

function setup() {
  return renderHook(() => useTrialSignupForm({ termsVersion: '2030-01' }), { wrapper });
}

type Hook = ReturnType<typeof setup>['result'];

function fillValidForm(result: Hook): void {
  act(() => {
    result.current.onBusinessNameChange('Lavacar BeloAuto');
    result.current.onSlugChange('lavacar-beloauto');
    result.current.onTaxIdChange('11222333000181');
    result.current.onTermsChange(true);
    result.current.gate.onVerify('turnstile-token');
  });
}

function problem(status: number, code: string, retryAfter?: number): ApiError {
  return new ApiError(status, 'x', { code }, retryAfter);
}

beforeEach(() => {
  createTenantSignup.mockReset();
  getSlugAvailability.mockReset().mockResolvedValue({ status: 'available' });
  push.mockReset();
});

describe('useTrialSignupForm — fields', () => {
  it('starts empty, idle and without a captcha token', () => {
    const { result } = setup();

    expect(result.current.values).toEqual({
      businessName: '',
      slug: '',
      taxId: '',
      termsAccepted: false,
    });
    expect(result.current.phase).toBe('idle');
    expect(result.current.gate.token).toBeNull();
  });

  it('lowercases the slug and masks the tax id as they are typed', () => {
    const { result } = setup();

    act(() => {
      result.current.onSlugChange('Lava-Car');
      result.current.onTaxIdChange('11222333000181');
    });

    expect(result.current.values.slug).toBe('lava-car');
    expect(result.current.values.taxId).toBe('11.222.333/0001-81');
  });

  it('proposes the address from the business name when the name field is left', () => {
    const { result } = setup();

    act(() => result.current.onBusinessNameChange('Lavação Belo Auto & Cia'));
    act(() => result.current.onBusinessNameBlur());

    expect(result.current.values.slug).toBe('lavacao-belo-auto-cia');
  });

  it('follows a changed name while the address was never chosen, then stops once it was typed', () => {
    const { result } = setup();

    act(() => result.current.onBusinessNameChange('Lavacar'));
    act(() => result.current.onBusinessNameBlur());
    act(() => result.current.onBusinessNameChange('Lavacar Top'));
    act(() => result.current.onBusinessNameBlur());
    expect(result.current.values.slug).toBe('lavacar-top');

    act(() => result.current.onSlugChange('meu-lava'));
    act(() => result.current.onBusinessNameChange('Outro Nome'));
    act(() => result.current.onBusinessNameBlur());
    expect(result.current.values.slug).toBe('meu-lava');
  });

  it('keeps the errors a submit just showed when the name field is left afterwards', async () => {
    const { result } = setup();
    act(() => result.current.onBusinessNameChange('Lavacar'));

    await act(async () => {
      await result.current.submit();
    });
    const shown = result.current.feedback.fieldErrors;
    expect(shown.taxId).toBeDefined();

    act(() => result.current.onBusinessNameBlur());

    expect(result.current.values.slug).toBe('lavacar');
    expect(result.current.feedback.fieldErrors).toEqual(shown);
    expect(result.current.feedback.error).toBe('Corrija os campos destacados.');
  });

  it('changes nothing when the name proposes the address the field already holds', () => {
    const { result } = setup();
    act(() => result.current.onBusinessNameChange('Lavacar'));
    act(() => result.current.onBusinessNameBlur());
    const before = result.current.values;

    act(() => result.current.onBusinessNameBlur());

    expect(result.current.values).toBe(before);
  });

  it('never overwrites an address picked from the suggestions, and refills once it is cleared', () => {
    const { result } = setup();

    act(() => result.current.onBusinessNameChange('Lavacar'));
    act(() => result.current.chooseSlug('lavacar-br'));
    act(() => result.current.onBusinessNameBlur());
    expect(result.current.values.slug).toBe('lavacar-br');

    act(() => result.current.onSlugChange(''));
    act(() => result.current.onBusinessNameBlur());
    expect(result.current.values.slug).toBe('lavacar');
  });
});

describe('useTrialSignupForm — submit', () => {
  it('refuses an empty form on every field, with nothing sent', async () => {
    const { result } = setup();

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.feedback.fieldErrors).toEqual({
      businessName: 'Informe o nome do negócio.',
      slug: 'Escolha o endereço do seu site.',
      taxId: 'Informe o CPF ou CNPJ.',
      terms: 'Aceite os Termos de Uso e a Política de Privacidade para continuar.',
    });
    expect(result.current.feedback.error).toBe('Corrija os campos destacados.');
    expect(createTenantSignup).not.toHaveBeenCalled();
  });

  it('sends nothing until the captcha has a token', async () => {
    const { result } = setup();
    fillValidForm(result);
    act(() => result.current.gate.onExpire());

    await act(async () => {
      await result.current.submit();
    });

    expect(createTenantSignup).not.toHaveBeenCalled();
  });

  it('posts the request with the session terms version and goes to the account-created page', async () => {
    createTenantSignup.mockResolvedValue({
      tenantSlug: 'lavacar-beloauto',
      nextPath: '/ikaro-trial/account-created',
    });
    const { result } = setup();
    fillValidForm(result);

    await act(async () => {
      await result.current.submit();
    });

    expect(createTenantSignup.mock.calls[0]?.[0]).toEqual({
      businessName: 'Lavacar BeloAuto',
      slug: 'lavacar-beloauto',
      countryCode: 'BR',
      taxId: '11222333000181',
      acceptedTermsVersion: '2030-01',
      turnstileToken: 'turnstile-token',
    });
    expect(push).toHaveBeenCalledWith('/ikaro-trial/account-created?tenant=lavacar-beloauto');
    expect(result.current.phase).toBe('submitting');
  });

  it.each([
    ['SIGNUP_SLUG_TAKEN', 'slug', 'Este endereço já está em uso. Escolha outro.'],
    ['SIGNUP_TAX_ID_INVALID', 'taxId', 'O documento fiscal informado é inválido.'],
    ['SIGNUP_TERMS_NOT_ACCEPTED', 'terms', expect.stringContaining('Termos de Uso')],
  ])('lands %s on its field and asks for a fresh token', async (code, field, message) => {
    createTenantSignup.mockRejectedValue(problem(422, code));
    const { result } = setup();
    fillValidForm(result);
    const keyBefore = result.current.gate.key;

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.feedback.fieldErrors[field]).toEqual(message);
    expect(result.current.phase).toBe('idle');
    expect(result.current.gate.token).toBeNull();
    expect(result.current.gate.key).toBe(keyBefore + 1);
  });

  it('records a slug refused on submit as taken, so the check offers suggestions', async () => {
    createTenantSignup.mockRejectedValue(problem(409, 'SIGNUP_SLUG_TAKEN'));
    const { result } = setup();
    fillValidForm(result);

    await act(async () => {
      await result.current.submit();
    });

    await waitFor(() => expect(result.current.slug.check.status).toBe('taken'));
  });

  it('keeps the rate-limit wait when a field is edited meanwhile', async () => {
    createTenantSignup.mockRejectedValue(problem(429, 'SIGNUP_RATE_LIMITED', 30));
    const { result } = setup();
    fillValidForm(result);
    await act(async () => {
      await result.current.submit();
    });

    act(() => result.current.onBusinessNameChange('Outro nome'));

    expect(result.current.phase).toBe('rate-limited');
    expect(result.current.waitSeconds).toBe(30);
  });

  it('shows the rate-limited state with the Retry-After countdown', async () => {
    createTenantSignup.mockRejectedValue(problem(429, 'SIGNUP_RATE_LIMITED', 30));
    const { result } = setup();
    fillValidForm(result);

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.phase).toBe('rate-limited');
    expect(result.current.waitSeconds).toBe(30);
  });

  it('keeps what was typed and lands in the failed phase after a 5xx, which a dismiss closes', async () => {
    createTenantSignup.mockRejectedValue(new ApiError(500, 'Internal server error'));
    const { result } = setup();
    fillValidForm(result);

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.phase).toBe('failed');
    expect(result.current.values.businessName).toBe('Lavacar BeloAuto');
    act(() => result.current.dismiss());
    expect(result.current.phase).toBe('idle');
  });

  it('reads a network failure as the same failed state', async () => {
    createTenantSignup.mockRejectedValue(new ApiError(0, 'Network Error'));
    const { result } = setup();
    fillValidForm(result);

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.phase).toBe('failed');
  });

  it('keeps the values and marks the tax id on the trial refusal', async () => {
    createTenantSignup.mockRejectedValue(problem(409, 'SIGNUP_TRIAL_NOT_AVAILABLE'));
    const { result } = setup();
    fillValidForm(result);

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.phase).toBe('trial-unavailable');
    expect(result.current.values.businessName).toBe('Lavacar BeloAuto');
    expect(result.current.feedback.fieldErrors).toEqual({
      taxId: 'Confira este número: ele pode já pertencer a outro teste.',
    });
  });

  it('refuses a tax id with bad check digits on submit, with nothing sent', async () => {
    const { result } = setup();
    fillValidForm(result);
    act(() => result.current.onTaxIdChange('11222333000182'));

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.feedback.fieldErrors.taxId).toBe(
      'O CPF ou CNPJ informado não é válido. Confira os números.',
    );
    expect(createTenantSignup).not.toHaveBeenCalled();
  });

  it('judges the check digits once the field is left, then follows what is typed', () => {
    const { result } = setup();

    act(() => result.current.onTaxIdChange('11222333000182'));
    expect(result.current.taxIdCheck).toBeNull();

    act(() => result.current.onTaxIdBlur());
    expect(result.current.taxIdCheck).toBe('taxIdInvalid');

    act(() => result.current.onTaxIdChange('11222333000181'));
    expect(result.current.taxIdCheck).toBeNull();
  });

  it('switches back to the Google step when the signup session is gone', async () => {
    createTenantSignup.mockRejectedValue(new AuthError('no session'));
    const { result } = setup();
    fillValidForm(result);

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.phase).toBe('session-expired');
  });

  it('shows the widget failure state when the server says Turnstile failed', async () => {
    createTenantSignup.mockRejectedValue(problem(400, 'SIGNUP_TURNSTILE_FAILED'));
    const { result } = setup();
    fillValidForm(result);

    await act(async () => {
      await result.current.submit();
    });

    await waitFor(() => expect(result.current.gate.failed).toBe(true));
    expect(result.current.gate.token).toBeNull();
  });
});

describe('useTrialSignupForm — turnstile gate', () => {
  it('flags a widget error or load timeout as a failure and clears it on retry', () => {
    const { result } = setup();

    act(() => result.current.gate.onFail());
    expect(result.current.gate.failed).toBe(true);

    const keyBefore = result.current.gate.key;
    act(() => result.current.gate.retry());
    expect(result.current.gate.failed).toBe(false);
    expect(result.current.gate.key).toBe(keyBefore + 1);
  });

  it('drops the token when it expires', () => {
    const { result } = setup();

    act(() => result.current.gate.onVerify('tok'));
    act(() => result.current.gate.onExpire());

    expect(result.current.gate.token).toBeNull();
  });
});
