import { useQuery } from '@tanstack/react-query';
import type { SignupSessionResponse } from '@ikaro/types';
import { getSignupSession } from '@/features/platform/api/signup';
import { AuthError } from '@/shared/lib/api/errors';

export type SignupSessionState =
  | { readonly status: 'loading' }
  // No signup session: the visitor has not signed in with Google yet (a `401`, the normal answer).
  | { readonly status: 'google' }
  | { readonly status: 'ready'; readonly session: SignupSessionResponse }
  // Anything but a `401`: a 5xx or a network failure. Showing the Google step here would send a
  // signed-in visitor through a second sign-in for a fault that is ours, so it is a retry state.
  | { readonly status: 'error'; readonly retry: () => void };

// The Google identity of the in-progress signup (UC-127). Never cached and never retried: the
// answer changes the moment the visitor returns from Google, and a `401` retried is still a `401`.
export function useSignupSession(): SignupSessionState {
  const query = useQuery({
    queryKey: ['signup', 'session'],
    queryFn: getSignupSession,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  if (query.data) return { status: 'ready', session: query.data };
  if (query.error instanceof AuthError) return { status: 'google' };
  if (query.isError) return { status: 'error', retry: () => void query.refetch() };
  return { status: 'loading' };
}
