// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingIdentityReadyResponse } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { InMemoryAddressLookup } from '@/shared/lib/address/in-memory-address-lookup';
import { makeTestQueryClient, renderWithIntl } from '@/test-utils';
import type { BillingTabAction } from '../model/billing-tab-action';
import { makeBillingSummary } from '../test/billing-test-data';
import { BillingIdentityTab } from './BillingIdentityTab';

const getBillingIdentity = vi.hoisted(() => vi.fn());
const updateBillingIdentity = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ getBillingIdentity, updateBillingIdentity }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const IDENTITY: BillingIdentityReadyResponse = {
  provisioning: false,
  taxIdType: 'CNPJ',
  taxId: '12345678000195',
  legalName: 'Lava Car Ltda',
  billingEmail: 'cobranca@lavacar.test',
  address: {
    street: 'Rua das Flores',
    number: '100',
    complement: null,
    neighborhood: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    zipCode: '01310100',
  },
};

const LOOKUP = new InMemoryAddressLookup({
  '20040020': {
    street: 'Rua da Assembleia',
    neighborhood: 'Centro',
    city: 'Rio de Janeiro',
    state: 'RJ',
  },
});

let seededClient: QueryClient | null = null;
const onActionChange = vi.fn<(action: BillingTabAction | null) => void>();

function Providers({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  const [client] = React.useState(() => seededClient ?? makeTestQueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderTab(summary = makeBillingSummary(), { locale = 'pt-BR', enabled = true } = {}) {
  return renderWithIntl(
    <BillingIdentityTab
      summary={summary}
      enabled={enabled}
      onActionChange={onActionChange}
      addressLookup={LOOKUP}
    />,
    { locale, contextWrapper: Providers },
  );
}

// The pane the tab last registered: the host draws its buttons.
function pane(): BillingTabAction {
  const call = onActionChange.mock.calls.filter(([action]) => action !== null).at(-1);
  if (!call?.[0]) throw new Error('the tab registered no pane');
  return call[0];
}

function button(key: string) {
  return pane().buttons.find((candidate) => candidate.key === key);
}

async function ready() {
  await screen.findByTestId('billing-identity-form');
}

beforeEach(() => {
  seededClient = null;
  vi.clearAllMocks();
  getBillingIdentity.mockResolvedValue(IDENTITY);
  updateBillingIdentity.mockResolvedValue({ ...IDENTITY, legalName: 'Novo Nome' });
});

describe('BillingIdentityTab — reading', () => {
  it('shows a loading skeleton while the identity is read', () => {
    getBillingIdentity.mockReturnValue(new Promise(() => undefined));
    renderTab();

    expect(screen.getByTestId('billing-identity-loading')).toBeTruthy();
  });

  it('does not read until the tab has been opened', () => {
    renderTab(makeBillingSummary(), { enabled: false });

    expect(getBillingIdentity).not.toHaveBeenCalled();
  });

  it('shows a retryable message when the first read fails, and recovers on retry', async () => {
    getBillingIdentity.mockRejectedValueOnce(new Error('down'));
    renderTab();

    const error = await screen.findByTestId('billing-identity-error');
    expect(error.getAttribute('role')).toBe('alert');
    await userEvent.click(within(error).getByRole('button'));

    await ready();
  });

  it('keeps the form and says the refresh failed when a later read fails', async () => {
    seededClient = makeTestQueryClient();
    seededClient.setQueryData(['billing', 'identity', 't-1'], IDENTITY);
    getBillingIdentity.mockRejectedValue(new Error('down'));
    renderTab();

    expect(await screen.findByTestId('billing-identity-refresh-error')).toBeTruthy();
    expect(screen.getByTestId('billing-identity-form')).toBeTruthy();
  });

  it('shows the provisioning state, with a retry, while the account is being created', async () => {
    getBillingIdentity.mockResolvedValue({ provisioning: true });
    renderTab();

    expect(await screen.findByTestId('billing-provisioning')).toBeTruthy();
    expect(screen.queryByTestId('billing-identity-form')).toBeNull();
  });

  it('draws nothing and reads nothing for an exempt account (the page notice is all it sees)', () => {
    renderTab(makeBillingSummary({ exempt: true }));

    expect(getBillingIdentity).not.toHaveBeenCalled();
    expect(screen.queryByTestId('billing-identity-form')).toBeNull();
    expect(screen.queryByTestId('billing-notice-address-required')).toBeNull();
  });

  it('flags a missing address on the tab', async () => {
    renderTab(makeBillingSummary({ addressRequired: true }));
    await ready();

    expect(screen.getByTestId('billing-notice-address-required')).toBeTruthy();
  });

  it('does not flag an address that is complete', async () => {
    renderTab();
    await ready();

    expect(screen.queryByTestId('billing-notice-address-required')).toBeNull();
  });
});

describe('BillingIdentityTab — the form', () => {
  it('labels every field in the billing country wording and fills them from the identity', async () => {
    renderTab();
    await ready();

    expect(screen.getByLabelText('CPF/CNPJ')).toHaveProperty('value', '12.345.678/0001-95');
    expect(screen.getByLabelText('Razão social')).toHaveProperty('value', 'Lava Car Ltda');
    expect(screen.getByLabelText('E-mail de cobrança')).toHaveProperty(
      'value',
      'cobranca@lavacar.test',
    );
    expect(screen.getByLabelText('CEP')).toHaveProperty('value', '01310100');
    expect(screen.getByLabelText('Rua')).toHaveProperty('value', 'Rua das Flores');
    expect(screen.getByLabelText('UF')).toHaveProperty('value', 'SP');
    expect(screen.getByLabelText('Tipo de documento')).toHaveProperty('value', 'CNPJ');
  });

  it('draws the English labels for an English locale', async () => {
    renderTab(makeBillingSummary(), { locale: 'en' });
    await ready();

    expect(screen.getByLabelText('Legal name')).toBeTruthy();
    expect(screen.getByLabelText('Billing e-mail')).toBeTruthy();
  });

  it('registers Salvar, the hint and a clean tab while nothing is edited', async () => {
    renderTab();
    await ready();

    expect(pane().dirty).toBe(false);
    expect(button('save')?.disabled).toBe(true);
    expect(button('revert')).toMatchObject({ label: 'Descartar alterações', disabled: true });
  });

  it('marks the tab dirty and offers Descartar alterações once a field is edited', async () => {
    renderTab();
    await ready();

    await userEvent.type(screen.getByLabelText('Razão social'), ' S/A');

    await waitFor(() => expect(pane().dirty).toBe(true));
    expect(button('save')?.disabled).toBe(false);
    expect(button('revert')?.disabled).toBe(false);
  });

  it('disables Descartar alterações while a save is pending', async () => {
    updateBillingIdentity.mockReturnValue(new Promise(() => undefined));
    renderTab();
    await ready();
    await userEvent.type(screen.getByLabelText('Razão social'), ' S/A');
    await waitFor(() => expect(button('revert')?.disabled).toBe(false));

    act(() => void button('save')?.onClick?.());

    await waitFor(() => expect(updateBillingIdentity).toHaveBeenCalledOnce());
    await waitFor(() => expect(button('revert')?.disabled).toBe(true));
  });

  it('lists no Descartar alterações while loading, after a failed read or while provisioning', async () => {
    const registered = (): readonly string[] =>
      onActionChange.mock.calls.flatMap(([action]) =>
        action ? action.buttons.map((candidate) => candidate.key) : [],
      );

    getBillingIdentity.mockReturnValue(new Promise(() => undefined));
    const loading = renderTab();
    expect(screen.getByTestId('billing-identity-loading')).toBeTruthy();
    expect(registered()).not.toContain('revert');
    loading.unmount();

    getBillingIdentity.mockRejectedValue(new Error('down'));
    const failed = renderTab();
    await screen.findByTestId('billing-identity-error');
    expect(registered()).not.toContain('revert');
    failed.unmount();

    getBillingIdentity.mockResolvedValue({ provisioning: true });
    renderTab();
    await screen.findByTestId('billing-provisioning');
    expect(registered()).not.toContain('revert');
  });

  it('Descartar alterações restores what was loaded', async () => {
    renderTab();
    await ready();
    await userEvent.type(screen.getByLabelText('Razão social'), ' S/A');
    await waitFor(() => expect(button('revert')).toBeDefined());

    act(() => button('revert')?.onClick?.());

    await waitFor(() =>
      expect(screen.getByLabelText('Razão social')).toHaveProperty('value', 'Lava Car Ltda'),
    );
    expect(pane().dirty).toBe(false);
  });

  it('fills the address from the postal code', async () => {
    getBillingIdentity.mockResolvedValue({ ...IDENTITY, address: null });
    renderTab(makeBillingSummary({ addressRequired: true }));
    await ready();

    await userEvent.type(screen.getByLabelText('CEP'), '20040020');

    await waitFor(() =>
      expect(screen.getByLabelText('Rua')).toHaveProperty('value', 'Rua da Assembleia'),
    );
    expect(screen.getByLabelText('UF')).toHaveProperty('value', 'RJ');
    expect(screen.getByLabelText('Cidade')).toHaveProperty('value', 'Rio de Janeiro');
  });
});

describe('BillingIdentityTab — saving', () => {
  it('sends only what changed, confirms in the pane and ends clean', async () => {
    renderTab();
    await ready();
    const name = screen.getByLabelText('Razão social');
    await userEvent.clear(name);
    await userEvent.type(name, 'Novo Nome');
    await waitFor(() => expect(button('save')?.disabled).toBe(false));

    await act(async () => button('save')?.onClick?.());

    await waitFor(() => expect(updateBillingIdentity).toHaveBeenCalledOnce());
    expect(updateBillingIdentity.mock.calls[0]?.[0]).toEqual({ legalName: 'Novo Nome' });
    await waitFor(() => expect(pane().feedback?.variant).toBe('success'));
    expect(pane().feedback?.title).toBe('Dados de cobrança salvos');
    await waitFor(() => expect(pane().dirty).toBe(false));
  });

  it('refuses a blanked Brazilian tax id before any request, naming the field', async () => {
    renderTab();
    await ready();
    await userEvent.clear(screen.getByLabelText('CPF/CNPJ'));
    await waitFor(() => expect(button('save')?.disabled).toBe(false));

    await act(async () => button('save')?.onClick?.());

    expect(updateBillingIdentity).not.toHaveBeenCalled();
    expect(pane().feedback?.variant).toBe('error');
    const field = screen.getByLabelText('CPF/CNPJ');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('puts a refused tax id on the tax id field and the reason in the pane', async () => {
    updateBillingIdentity.mockRejectedValue(
      new ApiError(422, 'invalid', { code: 'BILLING_IDENTITY_TAX_ID_INVALID' }),
    );
    renderTab();
    await ready();
    const taxId = screen.getByLabelText('CPF/CNPJ');
    await userEvent.clear(taxId);
    await userEvent.type(taxId, '11111111111111');
    await waitFor(() => expect(button('save')?.disabled).toBe(false));

    await act(async () => button('save')?.onClick?.());

    await waitFor(() => expect(pane().feedback?.variant).toBe('error'));
    expect(screen.getByLabelText('CPF/CNPJ').getAttribute('aria-invalid')).toBe('true');
    // the typed value is kept
    expect(screen.getByLabelText('CPF/CNPJ')).toHaveProperty('value', '11111111111111');
  });

  it('says it could not save, keeping the form, when no problem body came back', async () => {
    updateBillingIdentity.mockRejectedValue(new ApiError(0, 'Network Error'));
    renderTab();
    await ready();
    await userEvent.type(screen.getByLabelText('Razão social'), 'x');
    await waitFor(() => expect(button('save')?.disabled).toBe(false));

    await act(async () => button('save')?.onClick?.());

    await waitFor(() =>
      expect(pane().feedback?.title).toBe('Não foi possível salvar. Tente novamente.'),
    );
    expect(pane().dirty).toBe(true);
  });

  // A suspended manager edits the billing data like any other: the backend allows it, so the web
  // carries no gate of its own.
  it('lets a suspended account edit and save', async () => {
    renderTab(makeBillingSummary({ status: 'SUSPENDED', suspensionReason: 'NON_PAYMENT' }));
    await ready();
    await userEvent.type(screen.getByLabelText('Razão social'), 'x');
    await waitFor(() => expect(button('save')?.disabled).toBe(false));

    await act(async () => button('save')?.onClick?.());

    await waitFor(() => expect(updateBillingIdentity).toHaveBeenCalledOnce());
  });

  it('keeps what was typed during the save instead of discarding it', async () => {
    let finish: (value: unknown) => void = () => undefined;
    updateBillingIdentity.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderTab();
    await ready();
    const name = screen.getByLabelText('Razão social');
    await userEvent.type(name, 'A');
    await waitFor(() => expect(button('save')?.disabled).toBe(false));
    act(() => void button('save')?.onClick?.());
    await waitFor(() => expect(updateBillingIdentity).toHaveBeenCalledOnce());

    await userEvent.type(name, 'B');
    await act(async () => finish({ ...IDENTITY, legalName: 'Lava Car LtdaA' }));

    expect(screen.getByLabelText('Razão social')).toHaveProperty('value', 'Lava Car LtdaAB');
  });
});
