import { useCallback } from 'react';
import {
  useUnsavedChangesGuard,
  type OnBackOverrideSetter,
  type UnsavedChangesGuard,
} from '@/shared/lib/unsaved-changes/use-unsaved-changes-guard';
import { useNavigationGuardRegistry } from '@/shared/lib/unsaved-changes/navigation-guard-context';
import { useCustomerTopbarStatus } from './customer-topbar-status-context';

// The customer account's wiring of the shared unsaved-changes guard: the topbar back is the
// customer shell's `onBackOverride`, and a tab, "+ Novo" or avatar-menu click is asked through the
// shell's interceptor slot (`ShellNavLink`).
export function useCustomerLeaveGuard(isDirty: boolean, leaveHref: string): UnsavedChangesGuard {
  const setTopbarBack = useCustomerTopbarStatus()?.setOnBackOverride;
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
