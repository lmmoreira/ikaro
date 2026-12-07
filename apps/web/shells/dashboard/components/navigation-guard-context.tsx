'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type {
  NavigationInterceptor,
  RegisterNavigationInterceptor,
} from '@/shared/lib/unsaved-changes/use-unsaved-changes-guard';

interface NavigationGuardRegistry {
  readonly register: RegisterNavigationInterceptor;
  // True when the page took the navigation over and the click must not go through.
  readonly intercept: (href: string) => boolean;
}

const NavigationGuardContext = createContext<NavigationGuardRegistry | null>(null);

// One interceptor slot for the page being shown, above both the shell and the page. The slot is a
// ref and the registry is created once, so a page registering or a dirty flag changing re-renders
// nothing; the shell's nav items read the slot only when they are clicked. A page owns the slot
// while it is mounted: a page with several dirty sources aggregates them and registers once.
export function NavigationGuardProvider({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const slot = useRef<NavigationInterceptor | null>(null);
  const registry = useMemo<NavigationGuardRegistry>(
    () => ({
      register: (interceptor) => {
        slot.current = interceptor;
        // A stale unregister (a page that unmounts after its successor registered) leaves the
        // successor's slot alone.
        return () => {
          if (slot.current === interceptor) slot.current = null;
        };
      },
      intercept: (href) => slot.current?.(href) ?? false,
    }),
    [],
  );
  return (
    <NavigationGuardContext.Provider value={registry}>{children}</NavigationGuardContext.Provider>
  );
}

// Null outside the dashboard shell: nothing is intercepted there.
export function useNavigationGuardRegistry(): NavigationGuardRegistry | null {
  return useContext(NavigationGuardContext);
}

// For a page whose own state decides when to ask (the hotsite editor): registers the interceptor
// once and always calls the latest one, so a changing closure re-registers nothing.
export function useRegisterNavigationInterceptor(interceptor: NavigationInterceptor): void {
  const registry = useNavigationGuardRegistry();
  const latest = useRef(interceptor);
  // A layout effect, so a click right after a non-discrete update never calls the previous closure.
  useLayoutEffect(() => {
    latest.current = interceptor;
  }, [interceptor]);
  useEffect(() => registry?.register((href) => latest.current(href)), [registry]);
}
