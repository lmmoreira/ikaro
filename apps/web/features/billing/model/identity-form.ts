import type { BillingIdentityReadyResponse, BillingIdentityUpdateRequest } from '@ikaro/types';
import type { CountrySpec, TaxIdType } from '@ikaro/i18n';
import type { ProblemDetailShape } from '@/shared/lib/api/errors';

// The form of the "Dados de cobrança" tab (UC-118): its values, the request they become and the field
// an error belongs to. Pure functions only; the hook and the components hold no rule.
//
// The web checks what it owns (presence, and the postal code and state formats the country's
// `AddressSpec` carries). The tax-id check digits and the e-mail are the backend value objects' rule
// (one rule, one layer): their refusal comes back as a code and is mapped to the field here.

export const ADDRESS_FIELDS = [
  'zipCode',
  'street',
  'number',
  'complement',
  'neighborhood',
  'city',
  'state',
] as const;

export type AddressField = (typeof ADDRESS_FIELDS)[number];
export type IdentityField = 'taxIdType' | 'taxId' | 'legalName' | 'billingEmail' | AddressField;
export type IdentityErrors = Partial<Record<IdentityField, string>>;

export interface IdentityFormValues {
  // The type the select shows; the number's type is only sent together with the number.
  readonly taxIdType: TaxIdType;
  // As the manager typed it (or as `formatTaxId` drew it): punctuation is dropped on submit.
  readonly taxId: string;
  readonly legalName: string;
  readonly billingEmail: string;
  readonly address: Readonly<Record<AddressField, string>>;
}

export type IdentityMessageKey =
  'fieldRequired' | 'taxIdRequired' | 'postalInvalid' | 'stateInvalid';

// Resolves a validation message; the caller binds it to `useTranslations`.
export type IdentityMessages = (
  key: IdentityMessageKey,
  params?: Readonly<Record<string, string | number>>,
) => string;

const CNPJ_LENGTH = 14;
const CPF_LENGTH = 11;

// The stored form: no punctuation, upper case (the backend returns and compares it that way).
export function normalizeTaxId(raw: string): string {
  return raw.replaceAll(/[^0-9A-Za-z]/g, '').toUpperCase();
}

// What the manager reads: `00.000.000/0000-00` (letters allowed in the first twelve) or
// `000.000.000-00`; any other document is shown as stored.
export function formatTaxId(type: TaxIdType | null, stored: string): string {
  if (type === 'CNPJ' && stored.length === CNPJ_LENGTH) {
    return `${stored.slice(0, 2)}.${stored.slice(2, 5)}.${stored.slice(5, 8)}/${stored.slice(8, 12)}-${stored.slice(12)}`;
  }
  if (type === 'CPF' && stored.length === CPF_LENGTH) {
    return `${stored.slice(0, 3)}.${stored.slice(3, 6)}.${stored.slice(6, 9)}-${stored.slice(9)}`;
  }
  return stored;
}

function emptyAddress(): Record<AddressField, string> {
  return Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, ''])) as Record<
    AddressField,
    string
  >;
}

export function toFormValues(
  identity: BillingIdentityReadyResponse,
  spec: CountrySpec,
): IdentityFormValues {
  const address = emptyAddress();
  for (const field of ADDRESS_FIELDS) address[field] = identity.address?.[field] ?? '';
  return {
    taxIdType: identity.taxIdType ?? spec.taxId.types[0] ?? 'OTHER',
    taxId: formatTaxId(identity.taxIdType, identity.taxId ?? ''),
    legalName: identity.legalName ?? '',
    billingEmail: identity.billingEmail ?? '',
    address,
  };
}

function comparable(values: IdentityFormValues) {
  return {
    taxIdType: values.taxIdType,
    taxId: normalizeTaxId(values.taxId),
    legalName: values.legalName.trim(),
    billingEmail: values.billingEmail.trim(),
    address: Object.fromEntries(
      ADDRESS_FIELDS.map((field) => [field, values.address[field].trim()]),
    ) as Record<AddressField, string>,
  };
}

// Unsaved changes: what the save would send differs from what was loaded. A different type with no
// number typed is not a change (the type is only sent together with the number).
export function isIdentityDirty(values: IdentityFormValues, initial: IdentityFormValues): boolean {
  const now = comparable(values);
  const before = comparable(initial);
  const typeChanged = now.taxId !== '' && now.taxIdType !== before.taxIdType;
  return (
    typeChanged ||
    now.taxId !== before.taxId ||
    now.legalName !== before.legalName ||
    now.billingEmail !== before.billingEmail ||
    ADDRESS_FIELDS.some((field) => now.address[field] !== before.address[field])
  );
}

interface Patch {
  readonly body: BillingIdentityUpdateRequest;
  readonly errors: IdentityErrors;
}

// BR: the id is replaced, never cleared; an account that holds none and saves another field sends
// nothing for it. A country where it is optional clears it with `null`.
function taxIdPatch(
  values: IdentityFormValues,
  initial: IdentityFormValues,
  spec: CountrySpec,
  message: IdentityMessages,
): Patch {
  const now = comparable(values);
  const before = comparable(initial);
  if (now.taxId === '') {
    if (before.taxId === '') return { body: {}, errors: {} };
    if (spec.taxId.required) return { body: {}, errors: { taxId: message('taxIdRequired') } };
    return { body: { taxId: null }, errors: {} };
  }
  if (now.taxId === before.taxId && now.taxIdType === before.taxIdType) {
    return { body: {}, errors: {} };
  }
  return { body: { taxIdType: now.taxIdType, taxId: now.taxId }, errors: {} };
}

// The name and the e-mail: untouched when unchanged, `null` when emptied.
function textPatch(
  values: IdentityFormValues,
  initial: IdentityFormValues,
): BillingIdentityUpdateRequest {
  const now = comparable(values);
  const before = comparable(initial);
  const body: BillingIdentityUpdateRequest = {};
  if (now.legalName !== before.legalName) body.legalName = now.legalName || null;
  if (now.billingEmail !== before.billingEmail) body.billingEmail = now.billingEmail || null;
  return body;
}

function requiredAddressFields(spec: CountrySpec): AddressField[] {
  const required: AddressField[] = ['zipCode', 'street', 'number', 'city', 'state'];
  if (spec.address.requireNeighborhood) required.push('neighborhood');
  return required;
}

// What the address is refused for: a required field left empty, a postal code or a state that does not
// match the country's pattern.
function addressErrors(
  address: Readonly<Record<AddressField, string>>,
  spec: CountrySpec,
  message: IdentityMessages,
): IdentityErrors {
  const errors: IdentityErrors = {};
  for (const field of requiredAddressFields(spec)) {
    if (address[field] === '') errors[field] = message('fieldRequired');
  }
  const { postalRegex, statePattern, postalLabel, postalPlaceholder, stateLabel } = spec.address;
  if (!errors.zipCode && postalRegex && !postalRegex.test(address.zipCode)) {
    errors.zipCode = message('postalInvalid', { label: postalLabel, example: postalPlaceholder });
  }
  if (!errors.state && statePattern && !statePattern.test(address.state)) {
    errors.state = message('stateInvalid', {
      label: stateLabel,
      max: spec.address.stateMaxLen ?? 2,
    });
  }
  return errors;
}

// The address is saved complete or not at all: the backend merges the sent fields over the stored
// ones and refuses a half-typed result, so the form sends the whole address, or nothing when it is
// untouched (or empty and there was none before).
function addressPatch(
  values: IdentityFormValues,
  initial: IdentityFormValues,
  spec: CountrySpec,
  message: IdentityMessages,
): Patch {
  const now = comparable(values).address;
  const before = comparable(initial).address;
  const changed = ADDRESS_FIELDS.some((field) => now[field] !== before[field]);
  const hadAddress = ADDRESS_FIELDS.some((field) => before[field] !== '');
  const anyTyped = ADDRESS_FIELDS.some((field) => now[field] !== '');
  if (!changed || (!hadAddress && !anyTyped)) return { body: {}, errors: {} };

  const state = now.state.toUpperCase();
  const errors = addressErrors({ ...now, state }, spec, message);
  if (Object.keys(errors).length > 0) return { body: {}, errors };

  return {
    errors,
    body: {
      address: {
        street: now.street,
        number: now.number,
        complement: now.complement || null,
        neighborhood: now.neighborhood || null,
        city: now.city,
        state,
        zipCode: now.zipCode,
      },
    },
  };
}

export interface IdentityUpdate {
  readonly errors: IdentityErrors;
  // `null` while any field is invalid: nothing is sent.
  readonly body: BillingIdentityUpdateRequest | null;
}

// Validates the form and builds the `PUT` body: a patch of what changed.
export function buildIdentityUpdate(
  values: IdentityFormValues,
  initial: IdentityFormValues,
  spec: CountrySpec,
  message: IdentityMessages,
): IdentityUpdate {
  const taxId = taxIdPatch(values, initial, spec, message);
  const address = addressPatch(values, initial, spec, message);
  const errors: IdentityErrors = { ...taxId.errors, ...address.errors };
  if (Object.keys(errors).length > 0) return { errors, body: null };
  return { errors, body: { ...taxId.body, ...textPatch(values, initial), ...address.body } };
}

const ERROR_CODE_FIELD: Readonly<Record<string, IdentityField>> = {
  BILLING_IDENTITY_TAX_ID_INVALID: 'taxId',
  BILLING_IDENTITY_EMAIL_INVALID: 'billingEmail',
  ADDRESS_POSTAL_CODE_INVALID: 'zipCode',
  ADDRESS_STATE_INVALID: 'state',
  ADDRESS_NEIGHBORHOOD_REQUIRED: 'neighborhood',
};

function isAddressField(value: unknown): value is AddressField {
  return (ADDRESS_FIELDS as readonly unknown[]).includes(value);
}

// The identity refusals carry no `field` in the problem body: the field comes from the code, and a
// missing address field from `params.field`. A code that names no field is a pane message only.
export function identityErrorField(shape: ProblemDetailShape | null): IdentityField | null {
  if (!shape?.code) return null;
  if (shape.code === 'ADDRESS_FIELD_REQUIRED') {
    const field = shape.params?.field;
    return isAddressField(field) ? field : null;
  }
  return ERROR_CODE_FIELD[shape.code] ?? null;
}

export interface IdentityOwnLabels {
  readonly legalName: string;
  readonly billingEmail: string;
  readonly neighborhood: string;
}

// The label the manager sees for a field: the country's own wording (`CountrySpec`) for the tax id and
// the address, ours for the rest. Used to list the fields of a "fix these fields" message.
export function identityFieldLabel(
  field: IdentityField,
  spec: CountrySpec,
  own: IdentityOwnLabels,
): string {
  const { address } = spec;
  const labels: Record<IdentityField, string> = {
    taxIdType: spec.taxId.label,
    taxId: spec.taxId.label,
    legalName: own.legalName,
    billingEmail: own.billingEmail,
    zipCode: address.postalLabel,
    street: address.streetLabel,
    number: address.numberLabel,
    complement: address.complementLabel,
    neighborhood: address.neighborhoodLabel ?? own.neighborhood,
    city: address.cityLabel,
    state: address.stateLabel,
  };
  return labels[field];
}
