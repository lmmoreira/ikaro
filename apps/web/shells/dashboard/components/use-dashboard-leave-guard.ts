import {
  useUnsavedChangesGuard,
  type UnsavedChangesGuard,
} from '@/shared/lib/unsaved-changes/use-unsaved-changes-guard';
import { useDashboardTopbarStatus } from './topbar-status-context';

// The dashboard's wiring of the shared unsaved-changes guard: the topbar back button is the
// dashboard shell's `onBackOverride`, which a form page would otherwise have to fetch and pass in.
export function useDashboardLeaveGuard(isDirty: boolean, leaveHref: string): UnsavedChangesGuard {
  const setOnBackOverride = useDashboardTopbarStatus()?.setOnBackOverride;
  return useUnsavedChangesGuard({ isDirty, leaveHref, setOnBackOverride });
}
