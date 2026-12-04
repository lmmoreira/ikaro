// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ptBRMessages from '@ikaro/i18n/locales/pt-BR/web.json';
import type { BillingIdentityReadyResponse } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { makeTestQueryClient } from '@/test-utils';
import { useBillingIdentityForm } from './useBillingIdentityForm';

const updateBillingIdentity = vi.hoisted(() => vi.fn());
vi.mock('@/features/billing/api/billing', () => ({ updateBillingIdentity }));
vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 't-1', tenantSlug: 'lavacar', role: 'MANAGER' }),
}));

const IDENTITY: BillingIdentityReadyResponse = {
  provisioning: false,
  taxIdType: 'CNPJ',
  taxId: '12345678000195',
  legalName: 'Lava Car',
  billingEmail: null,
  address: null,
};

function setup(identity = IDENTITY) {
  const client = makeTestQueryClient();
  const wrapper = ({ children }: { readonly children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="pt-BR" messages={ptBRMessages} timeZone="UTC">
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  return renderHook(
    (props: { identity: BillingIdentityReadyResponse }) =>
      useBillingIdentityForm({ identity: props.identity, countryCode: 'BR' }),
    { wrapper, initialProps: { identity } },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  updateBillingIdentity.mockResolvedValue({ ...IDENTITY, legalName: 'Novo' });
});

describe('useBillingIdentityForm', () => {
  it('starts clean, with the loaded identity formatted for reading', () => {
    const { result } = setup();

    expect(result.current.dirty).toBe(false);
    expect(result.current.values.taxId).toBe('12.345.678/0001-95');
    expect(result.current.values.legalName).toBe('Lava Car');
    expect(result.current.pane).toBeNull();
  });

  it('is dirty after an edit and clean again after reverting', () => {
    const { result } = setup();

    act(() => result.current.changeFields({ legalName: 'Outro' }));
    expect(result.current.dirty).toBe(true);

    act(() => result.current.revert());
    expect(result.current.dirty).toBe(false);
    expect(result.current.values.legalName).toBe('Lava Car');
  });

  it('is not dirty when an edit is typed back to what it was', () => {
    const { result } = setup();

    act(() => result.current.changeFields({ legalName: 'Lava Car ' }));

    expect(result.current.dirty).toBe(false);
  });

  it('sends only the changed field, then settles on the saved identity', async () => {
    const { result, rerender } = setup();
    act(() => result.current.changeFields({ legalName: 'Novo' }));

    await act(() => result.current.save());

    expect(updateBillingIdentity.mock.calls[0]?.[0]).toEqual({ legalName: 'Novo' });
    expect(result.current.pane?.variant).toBe('success');
    rerender({ identity: { ...IDENTITY, legalName: 'Novo' } });
    await waitFor(() => expect(result.current.dirty).toBe(false));
    expect(result.current.values.legalName).toBe('Novo');
  });

  it('does nothing for a form with no change that is also invalid', async () => {
    const { result } = setup();
    act(() => result.current.changeFields({ taxId: '' }));

    await act(() => result.current.save());

    expect(updateBillingIdentity).not.toHaveBeenCalled();
    expect(result.current.pane?.variant).toBe('error');
    expect(result.current.wiring.fieldErrors.taxId).toBe(
      'Informe o documento fiscal: ele não pode ficar em branco.',
    );
  });

  it('keeps the draft and shows the problem when the save is refused', async () => {
    updateBillingIdentity.mockRejectedValue(
      new ApiError(422, 'bad', { code: 'BILLING_IDENTITY_TAX_ID_INVALID' }),
    );
    const { result } = setup();
    act(() => result.current.changeFields({ taxId: '11111111111111' }));

    await act(() => result.current.save());

    expect(result.current.pane?.variant).toBe('error');
    expect(result.current.wiring.fieldErrors.taxId).toBeTruthy();
    expect(result.current.dirty).toBe(true);
    expect(result.current.values.taxId).toBe('11111111111111');
  });

  it('follows a re-read identity while clean and ignores it while editing', () => {
    const { result, rerender } = setup();
    rerender({ identity: { ...IDENTITY, legalName: 'Depois' } });
    expect(result.current.values.legalName).toBe('Depois');

    act(() => result.current.changeFields({ legalName: 'Digitado' }));
    rerender({ identity: { ...IDENTITY, legalName: 'Mais tarde' } });

    expect(result.current.values.legalName).toBe('Digitado');
  });

  it('follows a re-read identity after an edit was typed back to what it was', () => {
    const { result, rerender } = setup();
    act(() => result.current.changeFields({ legalName: 'Lava Car ' }));
    expect(result.current.dirty).toBe(false);

    rerender({ identity: { ...IDENTITY, legalName: 'Depois' } });

    expect(result.current.values.legalName).toBe('Depois');
    expect(result.current.dirty).toBe(false);
  });

  // A tenant switch hands the form another tenant's identity: nothing of the first one is shown.
  it('shows the other tenant identity after a switch while nothing was edited', () => {
    const { result, rerender } = setup();

    rerender({
      identity: { ...IDENTITY, taxIdType: 'CPF', taxId: '12345678909', legalName: 'Outra Empresa' },
    });

    expect(result.current.values).toMatchObject({
      taxId: '123.456.789-09',
      legalName: 'Outra Empresa',
    });
    expect(result.current.dirty).toBe(false);
  });
});
