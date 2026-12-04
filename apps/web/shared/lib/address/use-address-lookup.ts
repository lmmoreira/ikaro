'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Address } from '@ikaro/types';
import { digitsOnly } from '@/shared/utils/digits-only';
import type { AddressLookup } from './address-lookup.port';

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

// The postal-code lookup of an address form, shared by the booking forms (hotsite and dashboard) and
// the billing identity form: a full postal code fills in street, neighbourhood, city and state.
//
// Only the latest change may land: every change of the code, a complete one or not, invalidates the
// lookup still in flight, so a slow answer never overwrites a newer code, a shortened one or a cleared
// one, and the "searching" state ends with the change that made the answer obsolete.
export function useAddressLookup({
  value,
  onChange,
  addressSpec,
  addressLookup,
}: UseAddressLookupParams): UseAddressLookupResult {
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupFailed, setLookupFailed] = useState(false);
  const lookupSeqRef = useRef(0);
  // The address as of the latest render: the answer lands on what the user has typed meanwhile (a
  // number, a complement), not on the address as it was when the code was typed.
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  });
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
        if (result) onChange({ ...valueRef.current, zipCode, ...result });
        else setLookupFailed(true);
      } catch {
        if (seq === lookupSeqRef.current) setLookupFailed(true);
      } finally {
        if (seq === lookupSeqRef.current) setIsLookingUp(false);
      }
    },
    [addressLookup, lookupService, onChange],
  );

  return { isLookingUp, lookupFailed, changeZipCode };
}
