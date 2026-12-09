import type { PublicPricesOfferedResponse, PublicPricesResponse } from '@ikaro/types';

// A usable list: the country is offered and has at least one price. "Not offered" and an empty list
// both read as "no prices to show", which the page presents as the `02d` notice with signup still
// possible. Pure and import-free of any transport, so the server read and the client hook share it
// (a module that imports `bffClient` is client-only and cannot be reached from a Server Component).
export function toOfferedPrices(
  response: PublicPricesResponse,
): PublicPricesOfferedResponse | null {
  if (!('countryCode' in response) || response.items.length === 0) return null;
  return response;
}
