import { useEffect, useState } from 'react';

// A whole-second countdown, used for the cosmetic waits of the signup pages: the resend cooldown and
// the `Retry-After` of a throttled signup. It never gates anything on its own: the server throttles.
export function useCountdown(): {
  readonly seconds: number;
  readonly start: (seconds: number) => void;
} {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds <= 0) return undefined;
    const timer = setTimeout(() => setSeconds((current) => current - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  return { seconds, start: setSeconds };
}
