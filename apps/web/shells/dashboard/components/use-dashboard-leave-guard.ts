import { useCallback } from 'react';
import {
  useUnsavedChangesGuard,
  type OnBackOverrideSetter,
  type UnsavedChangesGuard,
} from '@/shared/lib/unsaved-changes/use-unsaved-changes-guard';
import { useNavigationGuardRegistry } from '@/shared/lib/unsaved-changes/navigation-guard-context';
import { useDashboardTopbarStatus } from './topbar-status-context';

// The dashboard's wiring of the shared unsaved-changes guard: the topbar back button is the
// dashboard shell's `onBackOverride`, and a Sidebar, BottomNav or MoreSheet click is asked through
// the shell's interceptor slot; a form page would otherwise have to fetch and pass both in.
export function useDashboardLeaveGuard(isDirty: boolean, leaveHref: string): UnsavedChangesGuard {
  const setTopbarBack = useDashboardTopbarStatus()?.setOnBackOverride;
  const registry = useNavigationGuardRegistry();
  // The topbar's setter is a React state setter, which treats a bare function as an updater and
  // would call it at once: the handler is wrapped so React stores the handler itself.
  const setOnBackOverride = useCallback<OnBackOverrideSetter>(
    (handler) => setTopbarBack?.(handler === null ? null : () => handler),
    [setTopbarBack],
  );
  return useUnsavedChangesGuard({
    isDirty,
    leaveHref,
    setOnBackOverride: setTopbarBack === undefined ? undefined : setOnBackOverride,
    registerNavigationInterceptor: registry?.register,
  });
}
