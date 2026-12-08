import { useCallback } from 'react';
import {
  useUnsavedChangesGuard,
  type OnBackOverrideSetter,
  type UnsavedChangesGuard,
} from '@/shared/lib/unsaved-changes/use-unsaved-changes-guard';
import { useCustomerTopbarStatus } from './customer-topbar-status-context';

// The customer account's wiring of the shared unsaved-changes guard: the topbar back is the
// customer shell's `onBackOverride`. The account's own navigation (tab nav, "+ Novo", avatar menu)
// has no interceptor yet (TD75 Story 8), so only the Cancelar click, the topbar back and the
// browser's reload/close prompt are guarded.
export function useCustomerLeaveGuard(isDirty: boolean, leaveHref: string): UnsavedChangesGuard {
  const setTopbarBack = useCustomerTopbarStatus()?.setOnBackOverride;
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
  });
}
