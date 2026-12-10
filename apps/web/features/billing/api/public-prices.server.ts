import 'server-only';
import type { PublicPricesOfferedResponse, PublicPricesResponse } from '@ikaro/types';
import { bffPublicFetch } from '@/shared/lib/api/bff-server';
import { toOfferedPrices } from '../model/public-prices';

// The server read of the public list prices for the first paint of `/ikaro-trial`. The list changes
// rarely and is the same for every visitor, so it is cached for five minutes (the hotsite manifest's
// own revalidation window). A failed read is not an error page: the details page then renders the
// loading state and lets `usePublicPrices` fetch (and retry) from the browser, so signup is never
// blocked by the prices.
export const PUBLIC_PRICES_REVALIDATE_SECONDS = 300;

export async function fetchPublicPrices(
  country: string,
): Promise<PublicPricesOfferedResponse | null> {
  try {
    const res = await bffPublicFetch(
      `/public/billing/prices?country=${encodeURIComponent(country)}`,
      { next: { revalidate: PUBLIC_PRICES_REVALIDATE_SECONDS } },
    );
    if (!res.ok) return null;
    return toOfferedPrices((await res.json()) as PublicPricesResponse);
  } catch {
    return null;
  }
}
