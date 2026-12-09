import { useQuery } from '@tanstack/react-query';
import type { PublicPricesOfferedResponse } from '@ikaro/types';
import { getPublicPrices } from '../api/public-prices';
import { toOfferedPrices } from '../model/public-prices';

// The five-minute window the server read uses (`PUBLIC_PRICES_REVALIDATE_SECONDS`), so a client that
// already holds the server's answer does not read it again.
const PRICES_STALE_MS = 300_000;

export type PublicPricesState =
  | { readonly status: 'loading' }
  | { readonly status: 'ok'; readonly prices: PublicPricesOfferedResponse }
  | { readonly status: 'error'; readonly retry: () => void };

function publicPricesKey(country: string): readonly ['billing', 'public-prices', string] {
  return ['billing', 'public-prices', country];
}

// The price table of `/ikaro-trial` (UC-128): `02c` while loading, `02` once there is a list, `02d`
// when the read fails or the country has no prices, with a retry. The server's first read seeds the
// cache (`initial`), so the common case paints with prices and no request; when that read failed
// (`null`) the hook fetches from the browser, and the retry is a refetch. The visitor can start a
// trial in every state: the prices are information, never a precondition.
export function usePublicPrices(
  country: string,
  initial: PublicPricesOfferedResponse | null,
): PublicPricesState {
  const query = useQuery({
    queryKey: publicPricesKey(country),
    queryFn: async () => {
      const offered = toOfferedPrices(await getPublicPrices(country));
      if (!offered) throw new Error('No public prices for this country');
      return offered;
    },
    initialData: initial ?? undefined,
    staleTime: PRICES_STALE_MS,
    retry: false,
  });

  if (query.data) return { status: 'ok', prices: query.data };
  if (query.isError) return { status: 'error', retry: () => void query.refetch() };
  return { status: 'loading' };
}
