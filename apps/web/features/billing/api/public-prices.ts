import type { PublicPricesResponse } from '@ikaro/types';
import { bffClient } from '@/shared/lib/api/bff-client';

// `GET /v1/public/billing/prices?country=` (UC-128): the client read behind `usePublicPrices`. The
// first paint of the details page reads the same route on the server (`public-prices.server.ts`);
// this one exists because a server read cannot be retried, and the `02d` error state offers a retry.

// The country is the page's, not a price-list rule of the web: the supported-country rule is the
// backend's (`SIGNUP_SUPPORTED_COUNTRIES`), and an unoffered country comes back as "not offered".
export async function getPublicPrices(country: string): Promise<PublicPricesResponse> {
  const res = await bffClient.get<PublicPricesResponse>('/public/billing/prices', {
    params: { country },
  });
  return res.data;
}
