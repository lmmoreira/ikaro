'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Address } from '@ikaro/types';
import { digitsOnly } from '@/shared/utils/digits-only';
import type { AddressLookup, AddressLookupResult } from './address-lookup.port';

// The only part of a country's address spec the lookup reads. Both `HotsiteAddressSpec` (the
// hotsite manifest) and `AddressSpec` (`CountrySpec.address`) satisfy it, so a caller passes its
// spec as it is.
interface LookupSpec {
  readonly lookupService: 'viacep' | 'none';
}

interface UseAddressLookupParams {
  readonly value: Address;
  readonly onChange: (address: Address) => void;
  readonly addressSpec: LookupSpec;
  readonly addressLookup: AddressLookup;
}

interface UseAddressLookupResult {
  readonly isLookingUp: boolean;
  readonly lookupFailed: boolean;
  readonly changeZipCode: (zipCode: string) => Promise<void>;
}

const POSTAL_CODE_DIGITS = 8;

// A lookup answer fills only what it found: a blank field of the answer (ViaCEP leaves `bairro` empty
// for a city-wide code) never erases what the user typed meanwhile.
function foundFields(result: AddressLookupResult): Partial<AddressLookupResult> {
  return Object.fromEntries(Object.entries(result).filter(([, text]) => text !== ''));
}

function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

// The number of the latest request. It also moves on when the lookup service changes and when the hook
// unmounts, which is what ends a lookup that is still on its way.
function useLookupSequence(lookupService: LookupSpec['lookupService']) {
  const ref = useRef(0);
  useEffect(
    () => () => {
      ref.current += 1;
    },
    [lookupService],
  );
  return ref;
}

// The postal-code lookup of an address form, shared by the booking forms (hotsite and dashboard) and
// the billing identity form: a full postal code fills in street, neighbourhood, city and state.
//
// Only the latest request may be answered: every change of the code invalidates the lookup still in
// flight, so a slow answer never overwrites a newer, shortened or cleared code, and "searching" ends with
// the change that made the answer obsolete. A lookup also ends with the form that asked for it (it
// unmounts) and with the country's lookup service (it changes): a form that is reset by remounting it
// is never written to by an answer that was on its way.
export function useAddressLookup({
  value,
  onChange,
  addressSpec,
  addressLookup,
}: UseAddressLookupParams): UseAddressLookupResult {
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupFailed, setLookupFailed] = useState(false);
  const lookupSeqRef = useLookupSequence(addressSpec.lookupService);
  // The address as of the latest render: the answer lands on what the user has typed meanwhile (a
  // number, a complement), not on the address as it was when the code was typed.
  const valueRef = useLatest(value);
  const { lookupService } = addressSpec;

  const changeZipCode = useCallback(
    async (zipCode: string): Promise<void> => {
      const seq = ++lookupSeqRef.current;
      onChange({ ...valueRef.current, zipCode });
      setLookupFailed(false);

      const digits = digitsOnly(zipCode);
      if (lookupService !== 'viacep' || digits.length !== POSTAL_CODE_DIGITS) {
        setIsLookingUp(false);
        return;
      }

      setIsLookingUp(true);
      try {
        const result = await addressLookup.lookup(digits);
        if (seq !== lookupSeqRef.current) return;
        if (result) onChange({ ...valueRef.current, zipCode, ...foundFields(result) });
        else setLookupFailed(true);
      } catch {
        if (seq === lookupSeqRef.current) setLookupFailed(true);
      } finally {
        if (seq === lookupSeqRef.current) setIsLookingUp(false);
      }
    },
    [addressLookup, lookupSeqRef, lookupService, onChange, valueRef],
  );

  return { isLookingUp: isLookingUp && lookupService === 'viacep', lookupFailed, changeZipCode };
}
