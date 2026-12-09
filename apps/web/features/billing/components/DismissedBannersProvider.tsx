'use client';

import { useCallback, useMemo, useState } from 'react';
import { BannerDismissalContext } from '../hooks/banner-dismissal-context';

interface DismissedBannersProviderProps {
  readonly children: React.ReactNode;
}

export function DismissedBannersProvider({
  children,
}: DismissedBannersProviderProps): React.JSX.Element {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const dismiss = useCallback((key: string) => {
    setDismissed((current) => (current.has(key) ? current : new Set(current).add(key)));
  }, []);
  const value = useMemo(() => ({ dismissed, dismiss }), [dismissed, dismiss]);

  return (
    <BannerDismissalContext.Provider value={value}>{children}</BannerDismissalContext.Provider>
  );
}
