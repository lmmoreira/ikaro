// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { countrySpec } from '@ikaro/i18n';
import { InMemoryAddressLookup } from '@/shared/lib/address/in-memory-address-lookup';
import { renderWithIntl } from '@/test-utils';
import { axe } from '@/axe-helper';
import { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import { ADDRESS_FIELDS, type AddressField } from '../model/identity-form';
import { BillingAddressFields } from './BillingAddressFields';

const EMPTY = Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, ''])) as Record<
  AddressField,
  string
>;

const LOOKUP = new InMemoryAddressLookup({
  '20040020': {
    street: 'Rua da Assembleia',
    neighborhood: 'Centro',
    city: 'Rio de Janeiro',
    state: 'RJ',
  },
});

function Harness({ country }: Readonly<{ country: 'BR' | 'US' }>): React.JSX.Element {
  const [value, setValue] = React.useState(EMPTY);
  const { fieldProps, fieldErrors, fieldErrorId } = useFormFeedback();
  return (
    <BillingAddressFields
      value={value}
      onChange={setValue}
      spec={countrySpec(country).address}
      wiring={{ fieldProps, fieldErrors, fieldErrorId }}
      addressLookup={LOOKUP}
    />
  );
}

describe('BillingAddressFields', () => {
  it('draws the Brazilian fields with a neighbourhood and the postal-code hint', () => {
    renderWithIntl(<Harness country="BR" />);

    for (const label of ['CEP', 'Rua', 'Número', 'Bairro', 'Cidade', 'UF']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByText('Digite o CEP para preencher o endereço')).toBeTruthy();
  });

  it('draws the US wording and no neighbourhood where the country has none', () => {
    renderWithIntl(<Harness country="US" />);

    expect(screen.getByLabelText('ZIP Code')).toBeTruthy();
    expect(screen.queryByTestId('billing-identity-neighborhood')).toBeNull();
    expect(screen.queryByText('Digite o CEP para preencher o endereço')).toBeNull();
  });

  it('fills street, neighbourhood, city and state from a full postal code', async () => {
    renderWithIntl(<Harness country="BR" />);

    await userEvent.type(screen.getByLabelText('CEP'), '20040020');

    await waitFor(() =>
      expect(screen.getByLabelText('Rua')).toHaveProperty('value', 'Rua da Assembleia'),
    );
    expect(screen.getByLabelText('Bairro')).toHaveProperty('value', 'Centro');
    expect(screen.getByLabelText('UF')).toHaveProperty('value', 'RJ');
  });

  it('says so, and keeps the form editable, when the postal code is not found', async () => {
    renderWithIntl(<Harness country="BR" />);

    await userEvent.type(screen.getByLabelText('CEP'), '99999999');

    expect(await screen.findByTestId('billing-identity-lookup-failed')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Rua'), 'Rua X');
    expect(screen.getByLabelText('Rua')).toHaveProperty('value', 'Rua X');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderWithIntl(<Harness country="BR" />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
