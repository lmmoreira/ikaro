'use client';

import { useTranslations } from 'next-intl';
import { DiscardChangesDialog } from '@/shared/components/DiscardChangesDialog';
import type { ShellNavigationGuard } from '@/shared/lib/unsaved-changes/use-unsaved-changes-guard';

interface UnsavedChangesDialogProps {
  // Any guard: a create or edit page's (which extends this) or a top-level page's.
  readonly guard: ShellNavigationGuard;
  // Names what would be lost on this screen ("Você tem alterações não salvas neste recurso…").
  readonly description: string;
  readonly confirmTestId?: string;
}

// The unsaved-edits leave of a create or edit page: DiscardChangesDialog with the shared labels and
// the state of the page's leave guard. The one dialog stays DiscardChangesDialog; this only fills
// in the words every such page repeats.
export function UnsavedChangesDialog({
  guard,
  description,
  confirmTestId,
}: UnsavedChangesDialogProps): React.JSX.Element {
  const t = useTranslations('common.unsavedChanges');
  return (
    <DiscardChangesDialog
      open={guard.discardConfirmOpen}
      title={t('title')}
      description={description}
      keepEditingLabel={t('keepEditing')}
      discardLabel={t('discard')}
      onConfirmDiscard={guard.handleConfirmDiscard}
      onCancel={guard.closeDiscardConfirm}
      confirmTestId={confirmTestId}
    />
  );
}
