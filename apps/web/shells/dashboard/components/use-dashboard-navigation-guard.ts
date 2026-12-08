import {
  useShellNavigationGuard,
  type ShellNavigationGuard,
} from '@/shared/lib/unsaved-changes/use-unsaved-changes-guard';
import { useNavigationGuardRegistry } from '@/shared/lib/unsaved-changes/navigation-guard-context';

// The dashboard's wiring of the shell-navigation guard for a top-level page with no leave target
// (Settings, Billing): the Sidebar, BottomNav and MoreSheet ask first. Unlike
// `useDashboardLeaveGuard` it registers no topbar back, so the page grows no back arrow.
export function useDashboardNavigationGuard(isDirty: boolean): ShellNavigationGuard {
  const registry = useNavigationGuardRegistry();
  return useShellNavigationGuard({
    isDirty,
    registerNavigationInterceptor: registry?.register,
  });
}
