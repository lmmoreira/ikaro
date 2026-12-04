'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { TaxIdType } from '@ikaro/i18n';
import type { BillingIdentityReadyResponse } from '@ikaro/types';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { NativeSelect } from '@/shared/components/ui/native-select';
import type { AddressLookup } from '@/shared/lib/address/address-lookup.port';
import { useBillingIdentityForm, type IdentityFieldWiring } from '../hooks/useBillingIdentityForm';
import {
  useRegisterTabAction,
  type BillingTabAction,
  type BillingTabActionChange,
} from '../model/billing-tab-action';
import { BillingAddressFields } from './BillingAddressFields';
import { BillingIdentityField } from './BillingIdentityField';

interface BillingIdentityFormProps {
  readonly identity: BillingIdentityReadyResponse;
  readonly countryCode: string;
  readonly onActionChange: BillingTabActionChange;
  // Injectable for tests (the postal-code lookup); the real ViaCEP adapter by default.
  readonly addressLookup?: AddressLookup;
}

interface TaxIdFieldsProps {
  readonly types: readonly TaxIdType[];
  readonly type: TaxIdType;
  readonly taxId: string;
  readonly label: string;
  readonly example: string;
  readonly maxLength: number | null;
  readonly wiring: IdentityFieldWiring;
  readonly onChange: (change: { taxIdType?: TaxIdType; taxId?: string }) => void;
}

// The tax id: a type select where the country accepts more than one type (Brazil: CNPJ or CPF) and the
// number, with the country's own example under it. The format is checked by the server (UC-118).
function TaxIdFields({
  types,
  type,
  taxId,
  label,
  example,
  maxLength,
  wiring,
  onChange,
}: TaxIdFieldsProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.identity');
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {types.length > 1 && (
        <div className="sm:col-span-1">
          <Label htmlFor="billing-identity-tax-id-type">{t('fields.taxIdType')}</Label>
          <NativeSelect
            id="billing-identity-tax-id-type"
            data-testid="billing-identity-tax-id-type"
            value={type}
            onChange={(event) => onChange({ taxIdType: event.target.value as TaxIdType })}
          >
            {types.map((value) => (
              <option key={value} value={value}>
                {t(`taxIdTypes.${value}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <BillingIdentityField
        id="billing-identity-tax-id"
        name="taxId"
        className={types.length > 1 ? 'sm:col-span-2' : 'sm:col-span-3'}
        label={label}
        value={taxId}
        placeholder={example}
        maxLength={maxLength ?? undefined}
        onChange={(next) => onChange({ taxId: next })}
        wiring={wiring}
        hint={t('fields.taxIdHint', { example })}
        hintTestId="billing-identity-tax-id-hint"
      />
    </div>
  );
}

// The "Dados de cobrança" form (UC-118). The state and the save are in `useBillingIdentityForm`; this
// draws the fields and registers the pane (Salvar, Cancelar while there are unsaved changes).
export function BillingIdentityForm({
  identity,
  countryCode,
  onActionChange,
  addressLookup,
}: BillingIdentityFormProps): React.JSX.Element {
  const t = useTranslations('dashboard.billing.identity');
  const form = useBillingIdentityForm({ identity, countryCode });
  const { spec, values, wiring, dirty, isPending, pane, save, revert } = form;

  const saveLabel = isPending ? t('pane.saving') : t('pane.save');
  const revertLabel = t('pane.revert');
  const hint = t('pane.hint');
  const action = useMemo<BillingTabAction>(
    () => ({
      buttons: [
        {
          key: 'save',
          label: saveLabel,
          variant: 'default',
          onClick: () => void save(),
          disabled: !dirty || isPending,
          pending: isPending,
        },
        ...(dirty
          ? [
              {
                key: 'revert',
                label: revertLabel,
                variant: 'outline' as const,
                onClick: revert,
                disabled: isPending,
              },
            ]
          : []),
      ],
      hint,
      feedback: pane,
      dirty,
    }),
    [dirty, hint, isPending, pane, revert, revertLabel, save, saveLabel],
  );
  useRegisterTabAction(onActionChange, action);

  return (
    <form
      className="space-y-5"
      data-testid="billing-identity-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="text-sm text-gray-600">{t('intro')}</p>
      <TaxIdFields
        types={spec.taxId.types}
        type={values.taxIdType}
        taxId={values.taxId}
        label={spec.taxId.label}
        example={spec.taxId.placeholders[values.taxIdType] ?? ''}
        maxLength={values.taxIdType === 'OTHER' ? spec.taxId.maxLength : null}
        wiring={wiring}
        onChange={form.changeFields}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <BillingIdentityField
          id="billing-identity-legal-name"
          name="legalName"
          label={t('fields.legalName')}
          value={values.legalName}
          onChange={(legalName) => form.changeFields({ legalName })}
          wiring={wiring}
        />
        <BillingIdentityField
          id="billing-identity-billing-email"
          name="billingEmail"
          type="email"
          label={t('fields.billingEmail')}
          value={values.billingEmail}
          onChange={(billingEmail) => form.changeFields({ billingEmail })}
          wiring={wiring}
          hint={t('fields.billingEmailHint')}
        />
      </div>
      <div className="sm:max-w-[12rem]">
        <Label htmlFor="billing-identity-country">{t('fields.country')}</Label>
        <Input
          id="billing-identity-country"
          data-testid="billing-identity-country"
          value={countryCode}
          readOnly
          disabled
        />
      </div>
      <BillingAddressFields
        key={form.revision}
        value={values.address}
        onChange={form.changeAddress}
        spec={spec.address}
        wiring={wiring}
        addressLookup={addressLookup}
      />
    </form>
  );
}
