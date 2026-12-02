import { useEffect, useState } from 'react';

const REFRESH_MS = 60_000;

// The current time, kept current while the page stays mounted. The Resumo counts whole days (trial,
// suspension) from it, so a page left open across a date change, or a laptop that slept through one,
// must not keep counting from the day it was opened. It refreshes every minute and whenever the tab
// becomes visible again (a timer does not catch up at once after a sleep).
export function useNow(refreshMs: number = REFRESH_MS): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const refresh = () => setNow(new Date());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = setInterval(refresh, refreshMs);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshMs]);

  return now;
}
