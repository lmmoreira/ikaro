import { QueryClient } from '@tanstack/react-query';
import { QUERY_DEFAULT_OPTIONS } from '@/providers/query-provider';

// A client with the production defaults (a 30 s `staleTime`), except that a failed read does not
// retry, so a spec sees the error at once. A billing read that must be fresh sets its own
// `staleTime`; a client with bare defaults would hide a missing override.
export function makeBillingQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { ...QUERY_DEFAULT_OPTIONS.queries, retry: false } },
  });
}
