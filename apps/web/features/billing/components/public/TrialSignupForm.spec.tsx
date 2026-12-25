// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignupSessionResponse } from '@ikaro/types';
import { axe } from '@/axe-helper';
import { ApiError, AuthError } from '@/shared/lib/api/errors';
import { clearPublicEnv, makeTestQueryClient, renderWithIntl, stubPublicEnv } from '@/test-utils';
import { TrialSignupForm } from './TrialSignupForm';

const createTenantSignup = vi.hoisted(() => vi.fn());
const getSlugAvailability = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const widget = vi.hoisted(() => ({
  props: null as null | {
    onVerify: (token: string) => void;
    onExpire: () => void;
    onError: () => void;
    onLoadTimeout: () => void;
  },
  mounts: 0,
}));

vi.mock('@/features/platform/api/signup', () => ({ createTenantSignup, getSlugAvailability }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/shared/components/hotsite/TurnstileWidget', async () => {
  const react = await import('react');
  return {
    TurnstileWidget: (props: NonNullable<typeof widget.props>) => {
      react.useEffect(() => {
        widget.mounts += 1;
      }, []);
      widget.props = props;
      return <div data-testid="turnstile-widget" />;
    },
  };
});

const session: SignupSessionResponse = {
  email: 'maria.souza@gmail.com',
  name: 'Maria Souza',
  trialAvailable: true,
  termsVersion: '2030-01',
};

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <QueryClientProvider client={makeTestQueryClient()}>{children}</QueryClientProvider>;
}

function renderForm(locale = 'pt-BR') {
  return renderWithIntl(<TrialSignupForm session={session} talkToUsHref="/ikaro/booking" />, {
    locale,
    contextWrapper: Providers,
  });
}

function type(testId: string, value: string): void {
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
}

async function fillAndVerify(): Promise<void> {
  type('trial-business-name', 'Lavacar BeloAuto');
  type('trial-slug', 'lavacar-beloauto');
  type('trial-tax-id', '11222333000181');
  fireEvent.click(screen.getByTestId('trial-terms'));
  act(() => widget.props?.onVerify('captcha-token'));
  await waitFor(() => expect(screen.getByTestId('trial-submit')).toBeEnabled());
}

async function submit(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByTestId('trial-submit'));
  });
}

beforeEach(() => {
  createTenantSignup.mockReset();
  getSlugAvailability.mockReset().mockResolvedValue({ status: 'available' });
  push.mockReset();
  widget.props = null;
  widget.mounts = 0;
  stubPublicEnv({
    NEXT_PUBLIC_SITE_URL: 'https://ikaro.app',
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  });
});

afterEach(() => {
  clearPublicEnv();
});

describe('TrialSignupForm — fields', () => {
  it('shows the Google name and email read-only and never sends them', async () => {
    createTenantSignup.mockResolvedValue({ tenantSlug: 'lavacar-beloauto', nextPath: '/x' });
    renderForm();

    expect(screen.getByTestId('trial-session-name')).toHaveTextContent('Maria Souza');
    expect(screen.getByTestId('trial-session-email')).toHaveTextContent('maria.souza@gmail.com');
    expect(document.querySelector('input[value="Maria Souza"]')).toBeNull();

    await fillAndVerify();
    await submit();

    const body = createTenantSignup.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(JSON.stringify(body)).not.toContain('maria');
    expect(JSON.stringify(body)).not.toContain('Maria');
  });

  it('fills the address from the business name when that field is left, and the visitor can still edit it', () => {
    renderForm();

    type('trial-business-name', 'Lavação Belo Auto');
    expect(screen.getByTestId('trial-slug')).toHaveValue('');
    fireEvent.blur(screen.getByTestId('trial-business-name'));
    expect(screen.getByTestId('trial-slug')).toHaveValue('lavacao-belo-auto');

    type('trial-slug', 'meu-endereco');
    type('trial-business-name', 'Outro Nome');
    fireEvent.blur(screen.getByTestId('trial-business-name'));
    expect(screen.getByTestId('trial-slug')).toHaveValue('meu-endereco');
  });

  it('offers Brasil only, with no US option', () => {
    renderForm();

    const options = [...screen.getByTestId('trial-country').querySelectorAll('option')];
    expect(options.map((option) => option.textContent)).toEqual(['Brasil']);
    expect(screen.queryByText(/United States|Estados Unidos/)).not.toBeInTheDocument();
  });

  it('masks the tax id while typing: CPF first, CNPJ from the 12th character', () => {
    renderForm();

    type('trial-tax-id', '12345678909');
    expect(screen.getByTestId('trial-tax-id')).toHaveValue('123.456.789-09');
    type('trial-tax-id', '11222333000181');
    expect(screen.getByTestId('trial-tax-id')).toHaveValue('11.222.333/0001-81');
  });

  it('keeps the submit disabled until the captcha has a token (04)', async () => {
    renderForm();
    expect(screen.getByTestId('trial-submit')).toBeDisabled();

    act(() => widget.props?.onVerify('captcha-token'));

    await waitFor(() => expect(screen.getByTestId('trial-submit')).toBeEnabled());
  });

  it('links the Terms and the Privacy Policy to the version the session names', () => {
    renderForm();

    expect(screen.getByRole('link', { name: 'Termos de Uso' })).toHaveAttribute(
      'href',
      '/ikaro-trial/terms?v=2030-01',
    );
    expect(screen.getByRole('link', { name: 'Política de Privacidade' })).toHaveAttribute(
      'href',
      '/ikaro-trial/privacy?v=2030-01',
    );
  });
});

describe('TrialSignupForm — submit', () => {
  it('blocks the submit with the Terms unchecked and says why (04c)', async () => {
    renderForm();
    type('trial-business-name', 'Lavacar');
    type('trial-slug', 'lavacar');
    type('trial-tax-id', '11222333000181');
    act(() => widget.props?.onVerify('captcha-token'));
    await waitFor(() => expect(screen.getByTestId('trial-submit')).toBeEnabled());

    await submit();

    expect(createTenantSignup).not.toHaveBeenCalled();
    expect(screen.getByTestId('trial-form-banner')).toHaveTextContent(
      'Corrija os campos destacados.',
    );
    expect(screen.getByText(/Aceite os Termos de Uso/)).toBeInTheDocument();
  });

  it('creates the account with the session terms version and goes to the account-created page', async () => {
    createTenantSignup.mockResolvedValue({
      tenantSlug: 'lavacar-beloauto',
      nextPath: '/ikaro-trial/account-created',
    });
    renderForm();
    await fillAndVerify();

    await submit();

    expect(createTenantSignup.mock.calls[0]?.[0]).toEqual({
      businessName: 'Lavacar BeloAuto',
      slug: 'lavacar-beloauto',
      countryCode: 'BR',
      taxId: '11222333000181',
      acceptedTermsVersion: '2030-01',
      turnstileToken: 'captcha-token',
    });
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith('/ikaro-trial/account-created?tenant=lavacar-beloauto'),
    );
    expect(screen.getByTestId('trial-submit')).toHaveTextContent('Criando sua conta…');
  });

  it.each([
    ['SIGNUP_SLUG_TAKEN', 'Este endereço já está em uso. Escolha outro.'],
    ['SIGNUP_TAX_ID_INVALID', 'O documento fiscal informado é inválido.'],
    ['SIGNUP_TAX_ID_REQUIRED', 'Informe o documento fiscal.'],
    ['SIGNUP_SLUG_RESERVED', 'Este endereço é reservado. Escolha outro.'],
  ])('lands %s on its field (04b, 04c)', async (code, message) => {
    createTenantSignup.mockRejectedValue(new ApiError(422, 'x', { code }));
    renderForm();
    await fillAndVerify();

    await submit();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByTestId('trial-form-banner')).toBeInTheDocument();
  });

  it('offers free alternatives when the submit finds the slug taken after the live check said available (04b)', async () => {
    createTenantSignup.mockRejectedValue(new ApiError(409, 'x', { code: 'SIGNUP_SLUG_TAKEN' }));
    renderForm();
    await fillAndVerify();
    await screen.findByTestId('slug-available');

    await submit();

    const suggestions = await screen.findByTestId('slug-suggestions');
    expect(suggestions).toHaveTextContent('lavacar-beloauto-1');
    expect(screen.getByText('Este endereço já está em uso. Escolha outro.')).toBeInTheDocument();
  });

  it('remounts the Turnstile widget after every failed submit and waits for a new token', async () => {
    createTenantSignup.mockRejectedValue(new ApiError(422, 'x', { code: 'SIGNUP_SLUG_TAKEN' }));
    renderForm();
    await fillAndVerify();
    const mountsBefore = widget.mounts;

    await submit();

    await waitFor(() => expect(widget.mounts).toBe(mountsBefore + 1));
    expect(screen.getByTestId('trial-submit')).toBeDisabled();
  });

  it('shows the rate-limited state with the wait and disables the submit (04e)', async () => {
    createTenantSignup.mockRejectedValue(
      new ApiError(429, 'slow', { code: 'SIGNUP_RATE_LIMITED' }, 30),
    );
    renderForm();
    await fillAndVerify();

    await submit();

    expect(await screen.findByTestId('trial-rate-limited')).toHaveTextContent(
      'tente novamente em 30 segundos',
    );
    act(() => widget.props?.onVerify('fresh-token'));
    await waitFor(() =>
      expect(screen.getByTestId('trial-submit')).toHaveTextContent('Aguarde 30 s'),
    );
    expect(screen.getByTestId('trial-submit')).toBeDisabled();
  });

  it.each([
    ['a 5xx', new ApiError(500, 'Internal server error')],
    ['a timeout or network failure', new ApiError(0, 'timeout of 0ms exceeded')],
  ])(
    'shows the failed state after %s without claiming nothing was created (04f)',
    async (_l, error) => {
      createTenantSignup.mockRejectedValue(error);
      renderForm();
      await fillAndVerify();

      await submit();

      const failed = await screen.findByTestId('trial-failed');
      expect(failed).toHaveTextContent('Não conseguimos concluir o seu cadastro.');
      expect(failed).not.toHaveTextContent(/Nada foi criado/);
      expect(failed).toHaveTextContent('já recebeu o e-mail de convite');
      expect(screen.getByRole('link', { name: 'fale com a gente' })).toHaveAttribute(
        'href',
        '/ikaro/booking',
      );
      expect(screen.getByTestId('trial-business-name')).toHaveValue('Lavacar BeloAuto');
    },
  );

  it('keeps the form on the trial refusal, names both causes and marks the tax id', async () => {
    createTenantSignup.mockRejectedValue(
      new ApiError(409, 'x', { code: 'SIGNUP_TRIAL_NOT_AVAILABLE' }),
    );
    renderForm();
    await fillAndVerify();

    await submit();

    const banner = await screen.findByTestId('trial-unavailable');
    expect(banner).toHaveTextContent('para este CPF ou CNPJ, ou para a sua conta Google');
    expect(banner).toHaveTextContent('fale com a gente');
    expect(screen.getByTestId('trial-signup-form')).toBeInTheDocument();
    expect(screen.getByTestId('trial-business-name')).toHaveValue('Lavacar BeloAuto');
    expect(screen.getByTestId('trial-tax-id')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByTestId('trial-already-used')).not.toBeInTheDocument();
  });

  it('shows the check-digit message under the tax id once the field is left, and clears it when fixed', () => {
    renderForm();

    type('trial-tax-id', '11222333000182');
    expect(screen.getByTestId('trial-tax-id')).not.toHaveAttribute('aria-invalid');
    fireEvent.blur(screen.getByTestId('trial-tax-id'));
    expect(
      screen.getByText('O CPF ou CNPJ informado não é válido. Confira os números.'),
    ).toBeVisible();
    expect(screen.getByTestId('trial-tax-id')).toHaveAttribute('aria-invalid', 'true');

    type('trial-tax-id', '11222333000181');
    expect(
      screen.queryByText('O CPF ou CNPJ informado não é válido. Confira os números.'),
    ).not.toBeInTheDocument();
  });

  it('goes back to the Google step when the signup session is gone', async () => {
    createTenantSignup.mockRejectedValue(new AuthError('no session'));
    renderForm();
    await fillAndVerify();

    await submit();

    expect(await screen.findByTestId('trial-session-expired')).toBeInTheDocument();
    expect(screen.getByTestId('trial-google-button')).toBeInTheDocument();
  });
});

describe('TrialSignupForm — Turnstile failure (03b)', () => {
  it('shows the failure state with a retry when the widget cannot load or errors', async () => {
    renderForm();

    act(() => widget.props?.onLoadTimeout());

    const failed = await screen.findByTestId('trial-turnstile-failed');
    expect(failed).toHaveTextContent('Não foi possível verificar que você é uma pessoa.');
    expect(screen.getByTestId('trial-submit')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar verificação novamente' }));
    expect(await screen.findByTestId('trial-turnstile-status')).toBeInTheDocument();
  });

  it('shows the same state when the server says SIGNUP_TURNSTILE_FAILED', async () => {
    createTenantSignup.mockRejectedValue(
      new ApiError(400, 'x', { code: 'SIGNUP_TURNSTILE_FAILED' }),
    );
    renderForm();
    await fillAndVerify();

    await submit();

    expect(await screen.findByTestId('trial-turnstile-failed')).toBeInTheDocument();
  });
});

describe('TrialSignupForm — presentation', () => {
  it('renders in English', () => {
    renderForm('en');

    expect(
      screen.getByRole('heading', { name: 'Tell us about your business' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('trial-submit')).toHaveTextContent('Create my account');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderForm();

    expect(await axe(container)).toHaveNoViolations();
  });

  it('keeps the terms checkbox on the palette the public trial page always drew', () => {
    renderForm();

    expect(screen.getByTestId('trial-terms')).toHaveClass('border-gray-300', 'accent-blue-600');
  });
});
