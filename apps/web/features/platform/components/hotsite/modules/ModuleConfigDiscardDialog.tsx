'use client';

import { useTranslations } from 'next-intl';
import { DiscardChangesDialog } from '@/shared/components/DiscardChangesDialog';
import type { ModuleConfigDiscard } from '../useModuleConfigDiscard';

interface ModuleConfigDiscardDialogProps {
  readonly discard: Pick<
    ModuleConfigDiscard,
    'discardConfirmOpen' | 'confirmDiscard' | 'keepEditing'
  >;
}

// The one discard confirmation of the detailed editor's drill-down. The editor renders it beside
// both the module-config screen and its preview, because both hold the unapplied edit and either
// can be left: by "Back", by the topbar back arrow, or by a Sidebar, BottomNav or MoreSheet click.
// Whoever opens it (`useModuleConfigDiscard`) decides where a confirmed discard goes.
export function ModuleConfigDiscardDialog({
  discard,
}: ModuleConfigDiscardDialogProps): React.JSX.Element {
  const t = useTranslations('dashboard.hotsitePage.layout.configShell');
  return (
    <DiscardChangesDialog
      open={discard.discardConfirmOpen}
      title={t('discardConfirmTitle')}
      description={t('discardConfirmDescription')}
      keepEditingLabel={t('discardConfirmKeepEditing')}
      discardLabel={t('discardConfirmDiscardButton')}
      onConfirmDiscard={discard.confirmDiscard}
      onCancel={discard.keepEditing}
      confirmTestId="module-config-discard-confirm"
    />
  );
}
