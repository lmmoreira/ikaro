import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { resendSignupInvitation } from '@/features/platform/api/signup';
import { ApiError, AuthError } from '@/shared/lib/api/errors';
import { useCountdown } from './useCountdown';

// The cosmetic wait the page shows after a resend (UC-127 A10). The server throttles the route on
// its own (a `429`); this countdown only stops a visitor from tapping the button in a row.
const COOLDOWN_SECONDS = 60;

export type ResendOutcome =
  | { readonly kind: 'idle' }
  | { readonly kind: 'sent' }
  // The httpOnly resend credential is missing or expired.
  | { readonly kind: 'unauthorized' }
  | { readonly kind: 'rate-limited'; readonly retryAfterSeconds?: number }
  | { readonly kind: 'failed' };

export interface ResendInvitation {
  readonly outcome: ResendOutcome;
  // The first manager exists, so the one-click Google sign-in works. Only a successful resend answer
  // says so (a 401, a 429 or a network failure is never read as `ready`), and once it has, a later
  // failure does not take it back: the manager does not stop existing.
  readonly ready: boolean;
  readonly isPending: boolean;
  readonly cooldownSeconds: number;
  readonly resend: () => void;
}

function toOutcome(error: unknown): ResendOutcome {
  if (error instanceof AuthError) return { kind: 'unauthorized' };
  if (error instanceof ApiError && error.status === 429) {
    return { kind: 'rate-limited', retryAfterSeconds: error.retryAfterSeconds };
  }
  return { kind: 'failed' };
}

export function useResendInvitation(): ResendInvitation {
  const [outcome, setOutcome] = useState<ResendOutcome>({ kind: 'idle' });
  const [ready, setReady] = useState(false);
  const cooldown = useCountdown();
  const mutation = useMutation({
    mutationFn: resendSignupInvitation,
    retry: false,
    onSuccess: (answer) => {
      setOutcome({ kind: 'sent' });
      setReady((known) => known || answer.ready === true);
      cooldown.start(COOLDOWN_SECONDS);
    },
    onError: (error) => {
      const next = toOutcome(error);
      setOutcome(next);
      if (next.kind === 'rate-limited') {
        cooldown.start(next.retryAfterSeconds ?? COOLDOWN_SECONDS);
      }
    },
  });

  return {
    outcome,
    ready,
    isPending: mutation.isPending,
    cooldownSeconds: cooldown.seconds,
    resend: () => mutation.mutate(),
  };
}
