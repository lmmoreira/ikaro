// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HotsiteAddressSpec } from '@ikaro/types';
import {
  getHotsiteCustomerProfile,
  updateHotsiteCustomerProfile,
  UpdateHotsiteCustomerProfileError,
} from '@/features/platform/hotsite/api/customers';
import { clearPublicEnv, renderWithIntl, stubPublicEnv } from '@/test-utils';
import { InformationCompletionPrompt } from './InformationCompletionPrompt';

const usePathname = vi.hoisted(() => vi.fn<() => string | null>(() => '/lavacar-beloauto'));

vi.mock('next/navigation', () => ({ usePathname }));

vi.mock('@/features/platform/hotsite/api/customers', () => ({
  getHotsiteCustomerProfile: vi.fn(),
  updateHotsiteCustomerProfile: vi.fn(),
  UpdateHotsiteCustomerProfileError: class extends Error {
    constructor(
      public readonly status: number,
      public readonly code?: string,
      public readonly field?: string,
      public readonly violations: { field: string; code: string }[] = [],
    ) {
      super('mock');
    }
  },
}));

const addressSpec: HotsiteAddressSpec = {
  postalLabel: 'CEP',
  postalPlaceholder: '00000-000',
  stateLabel: 'UF',
  requireNeighborhood: true,
  neighborhoodLabel: 'Bairro',
  streetLabel: 'Rua',
  numberLabel: 'Número',
  complementLabel: 'Complemento',
  cityLabel: 'Cidade',
  lookupService: 'none',
};

const fullAddress = {
  street: 'Rua das Acácias',
  number: '45',
  complement: '',
  neighborhood: 'Jardim América',
  city: 'Belo Horizonte',
  state: 'MG',
  zipCode: '30130-020',
};

const profileEmpty = {
  customerId: 'c-1',
  email: 'joao@example.com',
  name: 'João Silva',
  phone: null,
  defaultAddress: null,
};

const profileComplete = {
  ...profileEmpty,
  phone: '+5511999999999',
  defaultAddress: fullAddress,
};

async function fillAddress(): Promise<void> {
  await userEvent.type(screen.getByLabelText('Rua'), fullAddress.street);
  await userEvent.type(screen.getByLabelText('Número'), fullAddress.number);
  await userEvent.type(screen.getByLabelText('Bairro'), fullAddress.neighborhood);
  await userEvent.type(screen.getByLabelText('Cidade'), fullAddress.city);
  await userEvent.type(screen.getByLabelText('UF'), fullAddress.state);
  await userEvent.type(screen.getByLabelText('CEP'), fullAddress.zipCode);
}

describe('InformationCompletionPrompt', () => {
  afterEach(() => {
    usePathname.mockReset();
    usePathname.mockReturnValue('/lavacar-beloauto');
    vi.mocked(getHotsiteCustomerProfile).mockReset();
    vi.mocked(updateHotsiteCustomerProfile).mockReset();
    clearPublicEnv();
  });

  it.each(['/ikaro-trial', '/ikaro-trial/signup', '/ikaro/ikaro-trial/account-created'])(
    'renders nothing and reads no profile under the signup pages (%s)',
    async (pathname) => {
      usePathname.mockReturnValue(pathname);
      vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);

      renderWithIntl(
        <InformationCompletionPrompt slug="ikaro" phonePrefix="+55" addressSpec={addressSpec} />,
      );

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(getHotsiteCustomerProfile).not.toHaveBeenCalled();
      expect(screen.queryByTestId('information-completion-prompt')).not.toBeInTheDocument();
    },
  );

  it('is unchanged on any other path of the same tenant', async () => {
    usePathname.mockReturnValue('/ikaro/booking');
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);

    renderWithIntl(
      <InformationCompletionPrompt slug="ikaro" phonePrefix="+55" addressSpec={addressSpec} />,
    );

    expect(await screen.findByTestId('information-completion-prompt')).toBeInTheDocument();
  });

  it('renders nothing while the profile request is pending', () => {
    vi.mocked(getHotsiteCustomerProfile).mockReturnValue(new Promise(() => {}));

    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );

    expect(screen.queryByTestId('information-completion-prompt')).not.toBeInTheDocument();
  });

  it('renders nothing when unauthenticated', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(null);

    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );

    await waitFor(() => expect(getHotsiteCustomerProfile).toHaveBeenCalled());
    expect(screen.queryByTestId('information-completion-prompt')).not.toBeInTheDocument();
  });

  it('renders nothing when both phone and address are already set', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileComplete);

    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );

    await waitFor(() => expect(getHotsiteCustomerProfile).toHaveBeenCalled());
    expect(screen.queryByTestId('information-completion-prompt')).not.toBeInTheDocument();
  });

  it('renders the mandatory prompt (no dismiss option) when both are missing', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);

    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );

    expect(await screen.findByTestId('information-completion-prompt')).toBeInTheDocument();
    expect(screen.getByTestId('information-completion-phone-prefix')).toHaveTextContent('+55');
    expect(screen.queryByText(/agora não/i)).not.toBeInTheDocument();
  });

  it('offers a sign-out link as the escape hatch for a customer who does not want to fill it in', async () => {
    stubPublicEnv({ NEXT_PUBLIC_BFF_URL: 'http://bff-test:3002/v1' });
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);

    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );

    const logoutLink = await screen.findByTestId('information-completion-logout');
    expect(logoutLink).toHaveAttribute(
      'href',
      'http://bff-test:3002/v1/auth/logout?tenantSlug=lavacar-beloauto',
    );
  });

  it('renders the prompt and pre-fills phone when only address is missing', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue({
      ...profileEmpty,
      phone: '+5511999999999',
    });

    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );

    expect(await screen.findByTestId('information-completion-prompt')).toBeInTheDocument();
    expect(screen.getByTestId('information-completion-phone-input')).toHaveValue('(11) 99999-9999');
  });

  it('shows the phone error and does not submit when phone is invalid', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);
    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );
    await screen.findByTestId('information-completion-prompt');

    await userEvent.type(screen.getByTestId('information-completion-phone-input'), '1199999');
    await userEvent.click(screen.getByTestId('information-completion-submit'));

    expect(await screen.findByTestId('information-completion-phone-error')).toHaveTextContent(
      'Digite um número de telefone válido (10 ou 11 dígitos).',
    );
    const phone = screen.getByTestId('information-completion-phone-input');
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(phone).toHaveAttribute('aria-describedby');
    await waitFor(() => expect(phone).toHaveFocus());
    // The message belongs to the field: no form-level box.
    expect(screen.queryByTestId('information-completion-error')).not.toBeInTheDocument();
    expect(updateHotsiteCustomerProfile).not.toHaveBeenCalled();
  });

  it('removes the phone message as soon as the customer edits the field', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);
    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );
    await screen.findByTestId('information-completion-prompt');
    await userEvent.type(screen.getByTestId('information-completion-phone-input'), '1199999');
    await userEvent.click(screen.getByTestId('information-completion-submit'));
    await screen.findByTestId('information-completion-phone-error');

    await userEvent.type(screen.getByTestId('information-completion-phone-input'), '9');

    expect(screen.queryByTestId('information-completion-phone-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('information-completion-phone-input')).not.toHaveAttribute(
      'aria-invalid',
    );
  });

  it('highlights address fields and does not submit when phone is valid but address is incomplete', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);
    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );
    await screen.findByTestId('information-completion-prompt');

    await userEvent.type(screen.getByTestId('information-completion-phone-input'), '1199999999');
    await userEvent.click(screen.getByTestId('information-completion-submit'));

    expect(screen.getByLabelText('Rua')).toHaveAttribute('aria-invalid', 'true');
    expect(updateHotsiteCustomerProfile).not.toHaveBeenCalled();
  });

  it('submits phone + address together once both are valid', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);
    vi.mocked(updateHotsiteCustomerProfile).mockResolvedValue(profileComplete);
    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );
    await screen.findByTestId('information-completion-prompt');

    await userEvent.type(screen.getByTestId('information-completion-phone-input'), '1199999999');
    await fillAddress();
    await userEvent.click(screen.getByTestId('information-completion-submit'));

    await waitFor(() =>
      expect(updateHotsiteCustomerProfile).toHaveBeenCalledWith('lavacar-beloauto', {
        phone: '+551199999999',
        defaultAddress: fullAddress,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId('information-completion-prompt')).not.toBeInTheDocument(),
    );
  });

  it('shows the specific translated message for a defaultAddress Zod violation', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);
    vi.mocked(updateHotsiteCustomerProfile).mockRejectedValue(
      new UpdateHotsiteCustomerProfileError(400, undefined, undefined, [
        { field: 'defaultAddress.zipCode', code: 'ADDRESS_POSTAL_CODE_INVALID' },
      ]),
    );
    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );
    await screen.findByTestId('information-completion-prompt');

    await userEvent.type(screen.getByTestId('information-completion-phone-input'), '1199999999');
    await fillAddress();
    await userEvent.click(screen.getByTestId('information-completion-submit'));

    expect(await screen.findByTestId('information-completion-error')).toHaveTextContent(
      'O CEP informado é inválido.',
    );
  });

  it('shows the specific translated message for a top-level code with no violations array (a backend Address VO rejection)', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);
    vi.mocked(updateHotsiteCustomerProfile).mockRejectedValue(
      new UpdateHotsiteCustomerProfileError(400, 'ADDRESS_STATE_INVALID', 'contactAddress'),
    );
    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );
    await screen.findByTestId('information-completion-prompt');

    await userEvent.type(screen.getByTestId('information-completion-phone-input'), '1199999999');
    await fillAddress();
    await userEvent.click(screen.getByTestId('information-completion-submit'));

    expect(await screen.findByTestId('information-completion-error')).toHaveTextContent(
      'O estado informado é inválido.',
    );
    expect(screen.getByLabelText('Rua')).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the specific translated message for a phone-format violation', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);
    vi.mocked(updateHotsiteCustomerProfile).mockRejectedValue(
      new UpdateHotsiteCustomerProfileError(400, undefined, undefined, [
        { field: 'phone', code: 'PHONE_FORMAT_INVALID' },
      ]),
    );
    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );
    await screen.findByTestId('information-completion-prompt');

    await userEvent.type(screen.getByTestId('information-completion-phone-input'), '1199999999');
    await fillAddress();
    await userEvent.click(screen.getByTestId('information-completion-submit'));

    expect(await screen.findByTestId('information-completion-phone-error')).toHaveTextContent(
      'O telefone informado é inválido.',
    );
    expect(screen.getByTestId('information-completion-phone-input')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('shows a generic fallback message on a failure with no recognizable code', async () => {
    vi.mocked(getHotsiteCustomerProfile).mockResolvedValue(profileEmpty);
    vi.mocked(updateHotsiteCustomerProfile).mockRejectedValue(
      new UpdateHotsiteCustomerProfileError(502),
    );
    renderWithIntl(
      <InformationCompletionPrompt
        slug="lavacar-beloauto"
        phonePrefix="+55"
        addressSpec={addressSpec}
      />,
    );
    await screen.findByTestId('information-completion-prompt');

    await userEvent.type(screen.getByTestId('information-completion-phone-input'), '1199999999');
    await fillAddress();
    await userEvent.click(screen.getByTestId('information-completion-submit'));

    const failure = await screen.findByTestId('information-completion-error');
    expect(failure).toHaveTextContent('Algo deu errado. Tente novamente.');
    expect(failure).toHaveAttribute('role', 'alert');
    // Branded skin: it is painted from the tenant radius, never from the dashboard component.
    expect(failure.style.borderRadius).toBe('var(--ba-radius)');
    // Never the dashboard FeedbackMessage (its classes would paint a fixed Tailwind red box).
    expect(failure.className).not.toContain('bg-red-50');
    expect(failure.className).not.toContain('border-red-300');
  });
});
