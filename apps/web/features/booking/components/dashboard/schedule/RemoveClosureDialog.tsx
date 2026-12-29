'use client';

import type { ScheduleClosure } from '@ikaro/types';
import { useTranslations } from 'next-intl';
import { useOpenGeneration } from '@/shared/lib/dialog/use-open-generation';
import { useRetainedValue } from '@/shared/lib/dialog/use-retained-value';
import { ScheduleRemovalDialog } from './ScheduleRemovalDialog';

interface RemoveClosureDialogProps {
  readonly open: boolean;
  readonly target: ScheduleClosure | null;
  readonly onClose: () => void;
  readonly onSubmit: (id: string) => Promise<void>;
  readonly resourceNameById: ReadonlyMap<string, string>;
}

function getReasonLabel(t: (key: string) => string, reason: ScheduleClosure['reason']): string {
  if (reason === 'MAINTENANCE') return t('reasonMaintenance');
  if (reason === 'HOLIDAY') return t('reasonHoliday');
  return t('reasonDayOff');
}

export function RemoveClosureDialog({
  open,
  target,
  onClose,
  onSubmit,
  resourceNameById,
}: RemoveClosureDialogProps): React.JSX.Element | null {
  const t = useTranslations('dashboard.schedule');

  // The page clears the target as it closes the dialog; the last one is kept while it leaves.
  const shown = useRetainedValue(target);
  // The dialog stays mounted while it leaves, so a failure shown for one removal would be there for the
  // next target: a key that changes when the dialog opens, never when it closes, resets it per opening.
  const generation = useOpenGeneration(open);
  if (!shown) return null;

  const resourceName = shown.resourceId ? resourceNameById.get(shown.resourceId) : undefined;

  return (
    <ScheduleRemovalDialog
      key={generation}
      open={open}
      target={shown}
      onClose={onClose}
      onSubmit={onSubmit}
      title={t('removeClosureTitle')}
      description={t('removeClosureDescription')}
      submitLabel={t('submitRemoveClosure')}
      submitVariant="destructive"
      summaryTitle={getReasonLabel(t, shown.reason)}
      rangeLabel={
        shown.startTime && shown.endTime ? `${shown.startTime}–${shown.endTime}` : t('allDay')
      }
      notesLabel={t('notesLabel')}
      resourceLabel={resourceName ? `${t('resourcePickerLabel')}: ${resourceName}` : null}
    />
  );
}
