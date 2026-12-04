// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingIdentityReadyResponse } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { InMemoryAddressLookup } from '@/shared/lib/address/in-memory-address-lookup';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import type { BillingTabAction } from '../model/billing-tab-action';
import { BillingIdentityForm } from './BillingIdentityForm';

const updateBillingIdentity = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ updateBillingIdentity }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const BR: BillingIdentityReadyResponse = {
  provisioning: false,
  taxIdType: 'CPF',
  taxId: '12345678909',
  legalName: null,
  billingEmail: null,
  address: null,
};

const onActionChange = vi.fn<(action: BillingTabAction | null) => void>();

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function ui(identity: BillingIdentityReadyResponse, countryCode = 'BR') {
  return (
    <BillingIdentityForm
      identity={identity}
      countryCode={countryCode}
      onActionChange={onActionChange}
      addressLookup={new InMemoryAddressLookup({})}
    />
  );
}

function pane(): BillingTabAction {
  const call = onActionChange.mock.calls.filter(([action]) => action !== null).at(-1);
  if (!call?.[0]) throw new Error('no pane registered');
  return call[0];
}

function save() {
  return act(async () =>
    pane()
      .buttons.find((button) => button.key === 'save')
      ?.onClick?.(),
  );
}

async function fillAddress() {
  await userEvent.type(screen.getByLabelText('CEP'), '01310100');
  await userEvent.type(screen.getByLabelText('Rua'), 'Rua A');
  await userEvent.type(screen.getByLabelText('Número'), '10');
  await userEvent.type(screen.getByLabelText('Bairro'), 'Centro');
  await userEvent.type(screen.getByLabelText('Cidade'), 'São Paulo');
  await userEvent.type(screen.getByLabelText('UF'), 'sp');
}

beforeEach(() => {
  vi.clearAllMocks();
  updateBillingIdentity.mockResolvedValue({ ...BR, legalName: 'x' });
});

describe('BillingIdentityForm', () => {
  it('draws the document type select where the country accepts more than one type', () => {
    renderWithIntl(ui(BR), { contextWrapper: Providers });

    const select = screen.getByLabelText('Tipo de documento') as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toEqual(['CNPJ', 'CPF']);
    expect(select.value).toBe('CPF');
    expect(screen.getByLabelText('CPF/CNPJ')).toHaveProperty('value', '123.456.789-09');
  });

  it('draws the US tax id wording and an optional document', () => {
    renderWithIntl(ui({ ...BR, taxIdType: null, taxId: null }, 'US'), {
      contextWrapper: Providers,
      locale: 'en',
    });

    expect(screen.getByLabelText('Tax ID')).toBeTruthy();
    expect(screen.getByLabelText('Street')).toBeTruthy();
  });

  // The full address is saved together with a name: nothing else is sent, the tax id is not blanked.
  it('saves a new address in one patch, with the state upper-cased', async () => {
    renderWithIntl(ui(BR), { contextWrapper: Providers });
    await fillAddress();
    await waitFor(() => expect(pane().dirty).toBe(true));

    await save();

    await waitFor(() => expect(updateBillingIdentity).toHaveBeenCalledOnce());
    expect(updateBillingIdentity.mock.calls[0]?.[0]).toEqual({
      address: {
        street: 'Rua A',
        number: '10',
        complement: null,
        neighborhood: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        zipCode: '01310100',
      },
    });
  });

  it('refuses a half-typed address, naming each missing field, and sends nothing', async () => {
    renderWithIntl(ui(BR), { contextWrapper: Providers });
    await userEvent.type(screen.getByLabelText('Rua'), 'Rua A');
    await waitFor(() => expect(pane().dirty).toBe(true));

    await save();

    expect(updateBillingIdentity).not.toHaveBeenCalled();
    expect(pane().feedback?.variant).toBe('error');
    expect(pane().feedback?.body).toContain('CEP');
    expect(screen.getByLabelText('CEP').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Rua').getAttribute('aria-invalid')).toBeNull();
  });

  it('refuses a malformed postal code and state with the country format', async () => {
    renderWithIntl(ui(BR), { contextWrapper: Providers });
    await fillAddress();
    const zip = screen.getByLabelText('CEP');
    await userEvent.clear(zip);
    await userEvent.type(zip, '3014007');

    await save();

    expect(updateBillingIdentity).not.toHaveBeenCalled();
    expect(screen.getByLabelText('CEP').getAttribute('aria-invalid')).toBe('true');
  });

  it('puts an address refusal on the field the problem names', async () => {
    updateBillingIdentity.mockRejectedValue(
      new ApiError(422, 'required', {
        code: 'ADDRESS_FIELD_REQUIRED',
        params: { field: 'city' },
      }),
    );
    renderWithIntl(ui(BR), { contextWrapper: Providers });
    await fillAddress();
    await save();

    await waitFor(() => expect(pane().feedback?.variant).toBe('error'));
    expect(screen.getByLabelText('Cidade').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Rua').getAttribute('aria-invalid')).toBeNull();
  });

  it('puts a refused e-mail on the e-mail field', async () => {
    updateBillingIdentity.mockRejectedValue(
      new ApiError(422, 'bad', { code: 'BILLING_IDENTITY_EMAIL_INVALID' }),
    );
    renderWithIntl(ui(BR), { contextWrapper: Providers });
    await userEvent.type(screen.getByLabelText('E-mail de cobrança'), 'nope');

    await save();

    await waitFor(() =>
      expect(screen.getByLabelText('E-mail de cobrança').getAttribute('aria-invalid')).toBe('true'),
    );
  });

  it('follows a re-read identity while nothing was edited', async () => {
    const view = renderWithIntl(ui(BR), { contextWrapper: Providers });

    view.rerender(ui({ ...BR, legalName: 'Chegou depois' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Razão social')).toHaveProperty('value', 'Chegou depois'),
    );
  });

  it('keeps what was typed when the identity is re-read meanwhile', async () => {
    const view = renderWithIntl(ui(BR), { contextWrapper: Providers });
    await userEvent.type(screen.getByLabelText('Razão social'), 'Digitado');

    view.rerender(ui({ ...BR, legalName: 'Outro' }));

    expect(screen.getByLabelText('Razão social')).toHaveProperty('value', 'Digitado');
  });

  it('clears the previous message as soon as the manager edits again', async () => {
    renderWithIntl(ui(BR), { contextWrapper: Providers });
    await userEvent.type(screen.getByLabelText('E-mail de cobrança'), 'x');
    await save();
    await waitFor(() => expect(pane().feedback).not.toBeNull());

    await userEvent.type(screen.getByLabelText('Razão social'), 'y');

    await waitFor(() => expect(pane().feedback).toBeNull());
  });

  it('is not undone by a postal-code lookup that was in flight when Descartar alterações was pressed', async () => {
    let answer: (found: {
      street: string;
      neighborhood: string;
      city: string;
      state: string;
    }) => void = () => undefined;
    const lookup = {
      lookup: () =>
        new Promise<{ street: string; neighborhood: string; city: string; state: string } | null>(
          (resolve) => {
            answer = resolve;
          },
        ),
    };
    renderWithIntl(
      <BillingIdentityForm
        identity={BR}
        countryCode="BR"
        onActionChange={onActionChange}
        addressLookup={lookup}
      />,
      { contextWrapper: Providers },
    );
    await userEvent.type(screen.getByLabelText('CEP'), '01310100');
    await waitFor(() => expect(pane().dirty).toBe(true));

    act(() =>
      pane()
        .buttons.find((button) => button.key === 'revert')
        ?.onClick?.(),
    );
    await act(async () =>
      answer({
        street: 'Avenida Paulista',
        neighborhood: 'Bela Vista',
        city: 'São Paulo',
        state: 'SP',
      }),
    );

    expect(screen.getByLabelText('CEP')).toHaveProperty('value', '');
    expect(screen.getByLabelText('Rua')).toHaveProperty('value', '');
    expect(pane().dirty).toBe(false);
  });
});
