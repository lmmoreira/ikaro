'use client';

import { useTranslations } from 'next-intl';
import type { AddressSpec } from '@ikaro/i18n';
import type { Address } from '@ikaro/types';
import type { AddressLookup } from '@/shared/lib/address/address-lookup.port';
import { useAddressLookup } from '@/shared/lib/address/use-address-lookup';
import { viaCepAddressLookup } from '@/shared/lib/address/viacep-address-lookup.adapter';
import type { IdentityFieldWiring } from '../hooks/useBillingIdentityForm';
import { ADDRESS_FIELDS, type AddressField } from '../model/identity-form';
import { BillingIdentityField } from './BillingIdentityField';

type AddressValues = Readonly<Record<AddressField, string>>;

interface BillingAddressFieldsProps {
  readonly value: AddressValues;
  readonly onChange: (address: AddressValues) => void;
  // The billing country's `CountrySpec.address`: labels, placeholders, neighbourhood and lookup.
  readonly spec: AddressSpec;
  readonly wiring: IdentityFieldWiring;
  // Injectable for tests; the real ViaCEP adapter by default, as in the booking address forms.
  readonly addressLookup?: AddressLookup;
}

function toAddress(values: AddressValues): Address {
  return { ...values };
}

function toValues(address: Address): AddressValues {
  return Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, address[field] ?? ''])) as Record<
    AddressField,
    string
  >;
}

// The country-driven billing address (UC-118): the same fields as the booking address, in the billing
// country's format, with the postal-code lookup of `useAddressLookup`. Billing-local on purpose: the
// three address fieldsets of the app are not drawn the same way (`docs/ENGINEERING_RULES_FRONTEND.md`
// § UI layer model promotes a pattern only when 3 places draw it alike).
export function BillingAddressFields({
  value,
  onChange,
  spec,
  wiring,
  addressLookup = viaCepAddressLookup,
}: BillingAddressFieldsProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.identity.address');
  const tFields = useTranslations('dashboard.billing.identity.fields');
  const { isLookingUp, lookupFailed, changeZipCode } = useAddressLookup({
    value: toAddress(value),
    onChange: (address) => onChange(toValues(address)),
    addressSpec: spec,
    addressLookup,
  });
  const set = (field: AddressField) => (next: string) => onChange({ ...value, [field]: next });

  let zipHint: string | undefined;
  let zipHintTestId: string | undefined;
  if (isLookingUp) [zipHint, zipHintTestId] = [t('searching'), 'billing-identity-lookup-searching'];
  else if (lookupFailed)
    [zipHint, zipHintTestId] = [t('notFound'), 'billing-identity-lookup-failed'];
  else if (spec.lookupService === 'viacep') zipHint = t('zipHint');

  return (
    <fieldset className="space-y-4" data-testid="billing-identity-address">
      <legend className="mb-3 text-sm font-semibold text-gray-900">{t('legend')}</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-6">
        <BillingIdentityField
          id="billing-identity-zip-code"
          name="zipCode"
          className="sm:col-span-2"
          label={spec.postalLabel}
          placeholder={spec.postalPlaceholder}
          value={value.zipCode}
          onChange={(zip) => void changeZipCode(zip)}
          wiring={wiring}
          hint={zipHint}
          hintTestId={zipHintTestId}
        />
        <BillingIdentityField
          id="billing-identity-street"
          name="street"
          className="sm:col-span-4"
          label={spec.streetLabel}
          value={value.street}
          onChange={set('street')}
          wiring={wiring}
        />
        <BillingIdentityField
          id="billing-identity-number"
          name="number"
          className="sm:col-span-2"
          label={spec.numberLabel}
          value={value.number}
          onChange={set('number')}
          wiring={wiring}
        />
        <BillingIdentityField
          id="billing-identity-complement"
          name="complement"
          className="sm:col-span-4"
          label={spec.complementLabel}
          value={value.complement}
          onChange={set('complement')}
          wiring={wiring}
        />
        {spec.requireNeighborhood && (
          <BillingIdentityField
            id="billing-identity-neighborhood"
            name="neighborhood"
            className="sm:col-span-3"
            label={spec.neighborhoodLabel ?? tFields('neighborhood')}
            value={value.neighborhood}
            onChange={set('neighborhood')}
            wiring={wiring}
          />
        )}
        <BillingIdentityField
          id="billing-identity-city"
          name="city"
          className={spec.requireNeighborhood ? 'sm:col-span-2' : 'sm:col-span-5'}
          label={spec.cityLabel}
          value={value.city}
          onChange={set('city')}
          wiring={wiring}
        />
        <BillingIdentityField
          id="billing-identity-state"
          name="state"
          className="sm:col-span-1"
          label={spec.stateLabel}
          maxLength={spec.stateMaxLen ?? undefined}
          value={value.state}
          onChange={set('state')}
          wiring={wiring}
        />
      </div>
    </fieldset>
  );
}
