import { describe, expect, it } from 'vitest';
import type { BillingIdentityReadyResponse } from '@ikaro/types';
import { countrySpec } from '@ikaro/i18n';
import {
  buildIdentityUpdate,
  formatTaxId,
  identityErrorField,
  identityFieldLabel,
  isIdentityDirty,
  normalizeTaxId,
  toFormValues,
  type IdentityFormValues,
  type IdentityMessages,
} from './identity-form';

const BR = countrySpec('BR');
const US = countrySpec('US');

const message: IdentityMessages = (key, params) =>
  params ? `${key}:${Object.values(params).join('|')}` : key;

function makeIdentity(
  overrides: Partial<BillingIdentityReadyResponse> = {},
): BillingIdentityReadyResponse {
  return {
    provisioning: false,
    taxIdType: 'CNPJ',
    taxId: '12345678000195',
    legalName: 'Lavacar BeloAuto Ltda',
    billingEmail: 'financeiro@beloauto.com.br',
    address: {
      street: 'Rua da Bahia',
      number: '1200',
      complement: null,
      neighborhood: 'Centro',
      city: 'Belo Horizonte',
      state: 'MG',
      zipCode: '30160-011',
    },
    ...overrides,
  };
}

function change(
  values: IdentityFormValues,
  patch: Partial<Omit<IdentityFormValues, 'address'>> & {
    address?: Partial<IdentityFormValues['address']>;
  },
): IdentityFormValues {
  return { ...values, ...patch, address: { ...values.address, ...patch.address } };
}

const loaded = toFormValues(makeIdentity(), BR);

describe('tax id formatting', () => {
  it('draws a stored CNPJ, an alphanumeric one and a CPF the way a manager reads them', () => {
    expect(formatTaxId('CNPJ', '12345678000195')).toBe('12.345.678/0001-95');
    expect(formatTaxId('CNPJ', '12ABC34501DE35')).toBe('12.ABC.345/01DE-35');
    expect(formatTaxId('CPF', '52998224725')).toBe('529.982.247-25');
    expect(formatTaxId('OTHER', 'PASS-1234')).toBe('PASS-1234');
  });

  it('normalises punctuation and case away', () => {
    expect(normalizeTaxId(' 12.abc.345/01de-35 ')).toBe('12ABC34501DE35');
  });
});

describe('toFormValues', () => {
  it('prefills the form, formats the tax id and turns nulls into empty fields', () => {
    const values = toFormValues(makeIdentity(), BR);
    expect(values).toMatchObject({
      taxIdType: 'CNPJ',
      taxId: '12.345.678/0001-95',
      legalName: 'Lavacar BeloAuto Ltda',
    });
    expect(values.address.complement).toBe('');
  });

  it('defaults an account with no identity to the first type the country accepts', () => {
    const values = toFormValues(
      makeIdentity({
        taxIdType: null,
        taxId: null,
        legalName: null,
        billingEmail: null,
        address: null,
      }),
      BR,
    );
    expect(values.taxIdType).toBe('CNPJ');
    expect(values.taxId).toBe('');
    expect(values.address.street).toBe('');
  });
});

describe('isIdentityDirty', () => {
  it('is clean right after loading, and when only punctuation or spacing differs', () => {
    expect(isIdentityDirty(loaded, loaded)).toBe(false);
    expect(
      isIdentityDirty(
        change(loaded, { taxId: '12345678000195', legalName: ' Lavacar BeloAuto Ltda ' }),
        loaded,
      ),
    ).toBe(false);
  });

  it('is dirty after any edit, and for a new type typed with its number', () => {
    expect(isIdentityDirty(change(loaded, { legalName: 'Outro' }), loaded)).toBe(true);
    expect(isIdentityDirty(change(loaded, { address: { city: 'Contagem' } }), loaded)).toBe(true);
    expect(
      isIdentityDirty(change(loaded, { taxIdType: 'CPF', taxId: '52998224725' }), loaded),
    ).toBe(true);
  });

  it('does not count a type changed with no number', () => {
    const none = toFormValues(makeIdentity({ taxIdType: null, taxId: null }), BR);
    expect(isIdentityDirty(change(none, { taxIdType: 'CPF' }), none)).toBe(false);
  });
});

describe('buildIdentityUpdate', () => {
  it('sends nothing for an untouched form', () => {
    expect(buildIdentityUpdate(loaded, loaded, BR, message)).toEqual({ errors: {}, body: {} });
  });

  it('sends only the field that changed; the name and the e-mail become null when emptied', () => {
    const named = buildIdentityUpdate(
      change(loaded, { legalName: 'Novo Nome' }),
      loaded,
      BR,
      message,
    );
    expect(named.body).toEqual({ legalName: 'Novo Nome' });

    const emptied = buildIdentityUpdate(
      change(loaded, { legalName: '  ', billingEmail: '' }),
      loaded,
      BR,
      message,
    );
    expect(emptied.body).toEqual({ legalName: null, billingEmail: null });
  });

  it('replaces a BR tax id with the chosen type and the stored form of the number', () => {
    const result = buildIdentityUpdate(
      change(loaded, { taxIdType: 'CPF', taxId: '529.982.247-25' }),
      loaded,
      BR,
      message,
    );
    expect(result.body).toEqual({ taxIdType: 'CPF', taxId: '52998224725' });
  });

  it('re-sends the type with the number when only the type changes', () => {
    const result = buildIdentityUpdate(change(loaded, { taxIdType: 'CPF' }), loaded, BR, message);
    expect(result.body).toEqual({ taxIdType: 'CPF', taxId: '12345678000195' });
  });

  it('sends a letters-and-digits CNPJ as typed, upper case, with no check digit rule of its own', () => {
    const result = buildIdentityUpdate(
      change(loaded, { taxId: '12.abc.345/01de-35' }),
      loaded,
      BR,
      message,
    );
    expect(result.body).toEqual({ taxIdType: 'CNPJ', taxId: '12ABC34501DE35' });
  });

  it('never blanks a BR tax id the account holds', () => {
    const result = buildIdentityUpdate(change(loaded, { taxId: '' }), loaded, BR, message);
    expect(result.errors).toEqual({ taxId: 'taxIdRequired' });
    expect(result.body).toBeNull();
  });

  it('omits the tax id when the account holds none and another field is saved', () => {
    const none = toFormValues(makeIdentity({ taxIdType: null, taxId: null }), BR);
    const result = buildIdentityUpdate(change(none, { legalName: 'Novo' }), none, BR, message);
    expect(result.errors).toEqual({});
    expect(result.body).toEqual({ legalName: 'Novo' });
  });

  it('clears an optional tax id with null (a country that does not require one)', () => {
    const usLoaded = toFormValues(makeIdentity({ taxIdType: 'EIN', taxId: '123456789' }), US);
    const result = buildIdentityUpdate(change(usLoaded, { taxId: '' }), usLoaded, US, message);
    expect(result.body).toEqual({ taxId: null });
  });

  it('sends the whole address, with the state in upper case and a blank complement as null', () => {
    const result = buildIdentityUpdate(
      change(loaded, { address: { city: 'Contagem', state: 'mg', complement: '  ' } }),
      loaded,
      BR,
      message,
    );
    expect(result.body).toEqual({
      address: {
        street: 'Rua da Bahia',
        number: '1200',
        complement: null,
        neighborhood: 'Centro',
        city: 'Contagem',
        state: 'MG',
        zipCode: '30160-011',
      },
    });
  });

  it('refuses a half-typed address and names every missing field', () => {
    const empty = toFormValues(makeIdentity({ address: null }), BR);
    const result = buildIdentityUpdate(
      change(empty, { address: { city: 'Contagem' } }),
      empty,
      BR,
      message,
    );
    expect(result.body).toBeNull();
    expect(Object.keys(result.errors).sort()).toEqual(
      ['neighborhood', 'number', 'state', 'street', 'zipCode'].sort(),
    );
  });

  it('refuses an emptied address: it is never cleared', () => {
    const blank = Object.fromEntries(
      Object.keys(loaded.address).map((field) => [field, '']),
    ) as IdentityFormValues['address'];
    const result = buildIdentityUpdate(change(loaded, { address: blank }), loaded, BR, message);
    expect(result.body).toBeNull();
    expect(result.errors.street).toBe('fieldRequired');
  });

  it('refuses a CEP and a UF the country format rejects, before any request', () => {
    const result = buildIdentityUpdate(
      change(loaded, { address: { zipCode: '30140-07', state: 'M1' } }),
      loaded,
      BR,
      message,
    );
    expect(result.body).toBeNull();
    expect(result.errors.zipCode).toBe('postalInvalid:CEP|00000-000');
    expect(result.errors.state).toBe('stateInvalid:UF|2');
  });

  it('needs no neighbourhood where the country has none', () => {
    const empty = toFormValues(makeIdentity({ taxIdType: null, taxId: null, address: null }), US);
    const result = buildIdentityUpdate(
      change(empty, {
        address: { street: 'Main St', number: '10', city: 'Austin', state: 'TX', zipCode: '78701' },
      }),
      empty,
      US,
      message,
    );
    expect(result.errors).toEqual({});
    expect(result.body?.address?.neighborhood).toBeNull();
  });

  it('sends nothing for an address that was empty and stays empty', () => {
    const empty = toFormValues(makeIdentity({ address: null }), BR);
    expect(buildIdentityUpdate(empty, empty, BR, message).body).toEqual({});
  });
});

describe('identityErrorField', () => {
  it.each([
    ['BILLING_IDENTITY_TAX_ID_INVALID', undefined, 'taxId'],
    ['BILLING_IDENTITY_EMAIL_INVALID', undefined, 'billingEmail'],
    ['ADDRESS_POSTAL_CODE_INVALID', undefined, 'zipCode'],
    ['ADDRESS_STATE_INVALID', undefined, 'state'],
    ['ADDRESS_NEIGHBORHOOD_REQUIRED', undefined, 'neighborhood'],
    ['ADDRESS_FIELD_REQUIRED', { field: 'street' }, 'street'],
    ['ADDRESS_FIELD_REQUIRED', { field: 'city' }, 'city'],
  ] as const)('maps %s to its field', (code, params, field) => {
    expect(identityErrorField({ code, params })).toBe(field);
  });

  it('names no field for another code, an unknown address field or no problem body', () => {
    expect(identityErrorField({ code: 'BILLING_PROVISIONING' })).toBeNull();
    expect(
      identityErrorField({ code: 'ADDRESS_FIELD_REQUIRED', params: { field: 'planet' } }),
    ).toBeNull();
    expect(identityErrorField(null)).toBeNull();
  });
});

describe('identityFieldLabel', () => {
  const own = {
    legalName: 'Razão social',
    billingEmail: 'E-mail de cobrança',
    neighborhood: 'Bairro',
  };

  it('uses the country wording for the tax id and the address, ours for the rest', () => {
    expect(identityFieldLabel('taxId', BR, own)).toBe('CPF/CNPJ');
    expect(identityFieldLabel('zipCode', BR, own)).toBe('CEP');
    expect(identityFieldLabel('state', BR, own)).toBe('UF');
    expect(identityFieldLabel('legalName', BR, own)).toBe('Razão social');
    expect(identityFieldLabel('billingEmail', US, own)).toBe('E-mail de cobrança');
  });

  it('falls back to our neighbourhood label where the country has none', () => {
    expect(identityFieldLabel('neighborhood', US, own)).toBe('Bairro');
  });
});
