import { useMutation } from '@tanstack/react-query';
import { createTenantSignup } from '@/features/platform/api/signup';

// The final signup `POST` (UC-127), through the same-origin `/v1` gateway. The mutation never
// retries: Turnstile's token is single-use, and an ambiguous outcome (a timeout, a 5xx) must not be
// repeated behind the visitor's back; the form decides what to show and remounts the widget.
export function useCreateTenantSignup() {
  return useMutation({ mutationFn: createTenantSignup, retry: false });
}
