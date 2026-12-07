'use client';

import { UnsavedChangesDialog } from '@/shared/components/UnsavedChangesDialog';
import { useDashboardNavigationGuard } from './use-dashboard-navigation-guard';

interface ShellNavigationGuardDialogProps {
  readonly isDirty: boolean;
  // Names what would be lost on this page ("Você tem alterações não salvas nas configurações…").
  readonly description: string;
  readonly confirmTestId?: string;
}

// The Sidebar, BottomNav and MoreSheet guard of a top-level page (Settings, Billing): registers the
// page's dirty state with the shell and renders the one unsaved-changes dialog. It draws nothing
// else and leaves the topbar alone, so a page adds it as a sibling of its form and keeps its own
// state, buttons and layout untouched.
export function ShellNavigationGuardDialog({
  isDirty,
  description,
  confirmTestId,
}: ShellNavigationGuardDialogProps): React.JSX.Element {
  const guard = useDashboardNavigationGuard(isDirty);
  return (
    <UnsavedChangesDialog guard={guard} description={description} confirmTestId={confirmTestId} />
  );
}
