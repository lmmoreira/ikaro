'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

// The app-wide query defaults. Exported so a spec builds its client from the same values and a
// hook that relies on a default (or must override it, as the billing reads do) is tested against them.
export const QUERY_DEFAULT_OPTIONS = { queries: { staleTime: 30_000, retry: 1 } } as const;

interface QueryProviderProps {
  readonly children: React.ReactNode;
}

export function QueryProvider({ children }: QueryProviderProps): React.JSX.Element {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: QUERY_DEFAULT_OPTIONS,
      }),
  );

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
