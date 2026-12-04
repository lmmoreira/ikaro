// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Address } from '@ikaro/types';
import type { AddressLookup, AddressLookupResult } from './address-lookup.port';
import { InMemoryAddressLookup } from './in-memory-address-lookup';
import { useAddressLookup } from './use-address-lookup';

const EMPTY: Address = {
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  zipCode: '',
};

const SAO_PAULO: AddressLookupResult = {
  street: 'Avenida Paulista',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
};

const BELO_HORIZONTE: AddressLookupResult = {
  street: 'Rua da Bahia',
  neighborhood: 'Centro',
  city: 'Belo Horizonte',
  state: 'MG',
};

// A lookup the test settles by hand, so two lookups can overlap and an answer can arrive late.
function deferredLookup() {
  const pending = new Map<string, (result: AddressLookupResult | null) => void>();
  const lookup: AddressLookup = {
    lookup: (cep) =>
      new Promise((resolve) => {
        pending.set(cep, resolve);
      }),
  };
  return {
    lookup,
    settle: (cep: string, result: AddressLookupResult | null) => pending.get(cep)?.(result),
  };
}

function setup(addressLookup: AddressLookup, lookupService: 'viacep' | 'none' = 'viacep') {
  return renderHook(() => {
    const [value, setValue] = useState<Address>(EMPTY);
    const lookup = useAddressLookup({
      value,
      onChange: setValue,
      addressSpec: { lookupService },
      addressLookup,
    });
    return { value, setValue, ...lookup };
  });
}

describe('useAddressLookup', () => {
  it('fills street, neighbourhood, city and state from a complete code', async () => {
    const { result } = setup(new InMemoryAddressLookup({ '01310100': SAO_PAULO }));

    await act(() => result.current.changeZipCode('01310-100'));

    expect(result.current.value).toMatchObject({ ...SAO_PAULO, zipCode: '01310-100' });
    expect(result.current.isLookingUp).toBe(false);
    expect(result.current.lookupFailed).toBe(false);
  });

  it('does not look up an incomplete code', async () => {
    const lookup = new InMemoryAddressLookup({});
    const { result } = setup(lookup);

    await act(() => result.current.changeZipCode('0131'));

    expect(lookup.calls).toEqual([]);
    expect(result.current.value.zipCode).toBe('0131');
  });

  it('does not look up when the country has no lookup service', async () => {
    const lookup = new InMemoryAddressLookup({ '90210000': SAO_PAULO });
    const { result } = setup(lookup, 'none');

    await act(() => result.current.changeZipCode('90210000'));

    expect(lookup.calls).toEqual([]);
    expect(result.current.value.street).toBe('');
  });

  it('flags a code the service does not know and keeps what was typed', async () => {
    const { result } = setup(new InMemoryAddressLookup({}));

    await act(() => result.current.changeZipCode('99999-999'));

    expect(result.current.lookupFailed).toBe(true);
    expect(result.current.value.zipCode).toBe('99999-999');
  });

  it('flags a lookup that throws', async () => {
    const failing: AddressLookup = { lookup: vi.fn().mockRejectedValue(new Error('offline')) };
    const { result } = setup(failing);

    await act(() => result.current.changeZipCode('01310-100'));

    expect(result.current.lookupFailed).toBe(true);
    expect(result.current.isLookingUp).toBe(false);
  });

  it('discards the answer of a code shortened before it landed, and ends the searching state', async () => {
    const { lookup, settle } = deferredLookup();
    const { result } = setup(lookup);

    let first!: Promise<void>;
    act(() => {
      first = result.current.changeZipCode('01310-100');
    });
    expect(result.current.isLookingUp).toBe(true);

    await act(() => result.current.changeZipCode('01310-10'));
    expect(result.current.isLookingUp).toBe(false);

    await act(async () => {
      settle('01310100', SAO_PAULO);
      await first;
    });

    expect(result.current.value.street).toBe('');
    expect(result.current.value.zipCode).toBe('01310-10');
  });

  it('discards the answer of a code that was cleared before it landed', async () => {
    const { lookup, settle } = deferredLookup();
    const { result } = setup(lookup);

    let first!: Promise<void>;
    act(() => {
      first = result.current.changeZipCode('01310-100');
    });
    await act(() => result.current.changeZipCode(''));
    await act(async () => {
      settle('01310100', SAO_PAULO);
      await first;
    });

    expect(result.current.value.street).toBe('');
    expect(result.current.value.zipCode).toBe('');
  });

  it('lets only the later of two overlapping complete codes land', async () => {
    const { lookup, settle } = deferredLookup();
    const { result } = setup(lookup);

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = result.current.changeZipCode('01310-100');
    });
    act(() => {
      second = result.current.changeZipCode('30140-071');
    });
    await act(async () => {
      settle('30140071', BELO_HORIZONTE);
      await second;
    });
    await act(async () => {
      settle('01310100', SAO_PAULO);
      await first;
    });

    expect(result.current.value).toMatchObject({ ...BELO_HORIZONTE, zipCode: '30140-071' });
    expect(result.current.isLookingUp).toBe(false);
  });

  it('keeps what was typed while the lookup ran', async () => {
    const { lookup, settle } = deferredLookup();
    const { result } = setup(lookup);

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.changeZipCode('01310-100');
    });
    act(() => {
      result.current.setValue((previous) => ({ ...previous, number: '1000' }));
    });
    await act(async () => {
      settle('01310100', SAO_PAULO);
      await pending;
    });

    expect(result.current.value).toMatchObject({ number: '1000', street: 'Avenida Paulista' });
  });

  describe('a lookup in flight when the form changes from outside', () => {
    it('drops its answer when the form that asked is gone (a Cancelar remounts it)', async () => {
      const deferred = deferredLookup();
      const { result, unmount } = setup(deferred.lookup);
      const seen = vi.spyOn(result.current, 'setValue');
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.changeZipCode('01310-100');
      });
      const { value } = result.current;

      unmount();
      await act(async () => {
        deferred.settle('01310100', SAO_PAULO);
        await pending;
      });

      expect(result.current.value).toBe(value);
      expect(seen).not.toHaveBeenCalled();
    });

    it('drops its answer when the country stops having a lookup', async () => {
      const deferred = deferredLookup();
      const service = { current: 'viacep' as 'viacep' | 'none' };
      const hook = renderHook(() => {
        const [value, setValue] = useState<Address>(EMPTY);
        const lookup = useAddressLookup({
          value,
          onChange: setValue,
          addressSpec: { lookupService: service.current },
          addressLookup: deferred.lookup,
        });
        return { value, ...lookup };
      });
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = hook.result.current.changeZipCode('01310-100');
      });

      service.current = 'none';
      hook.rerender();
      await act(async () => {
        deferred.settle('01310100', SAO_PAULO);
        await pending;
      });

      expect(hook.result.current.value.street).toBe('');
      expect(hook.result.current.isLookingUp).toBe(false);
    });
  });

  it('ignores the failure of a lookup that a newer code replaced', async () => {
    const rejects = new Map<string, (error: Error) => void>();
    const lookup: AddressLookup = {
      lookup: (cep) =>
        new Promise((_resolve, reject) => {
          rejects.set(cep, reject);
        }),
    };
    const { result } = setup(lookup);
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.changeZipCode('01310-100');
    });
    act(() => void result.current.changeZipCode('20040-020'));

    await act(async () => {
      rejects.get('01310100')?.(new Error('late failure'));
      await first;
    });

    expect(result.current.lookupFailed).toBe(false);
    expect(result.current.isLookingUp).toBe(true);
  });

  it('keeps what the user typed where the answer has a blank field', async () => {
    const { result } = setup(
      new InMemoryAddressLookup({ '01310100': { ...SAO_PAULO, neighborhood: '' } }),
    );
    act(() => result.current.setValue({ ...EMPTY, neighborhood: 'Centro' }));

    await act(() => result.current.changeZipCode('01310-100'));

    expect(result.current.value.neighborhood).toBe('Centro');
    expect(result.current.value.street).toBe(SAO_PAULO.street);
  });
});
