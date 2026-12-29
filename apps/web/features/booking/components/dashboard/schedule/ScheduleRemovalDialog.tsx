'use client';

import type { ReactNode, SubmitEvent } from 'react';
import { useTranslations } from 'next-intl';
import { BookingActionSheetShell } from '@/features/booking/components/dashboard/bookings/sheets/BookingActionSheetShell';
import { useRetainedValue } from '@/shared/lib/dialog/use-retained-value';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { ScheduleRemovalSummary } from './ScheduleRemovalSummary';
import { useConfirmRemoval } from './use-confirm-removal';

export interface ScheduleRemovalTarget {
  readonly id: string;
  readonly date: string;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly notes?: string | null;
}

interface ScheduleRemovalDialogProps {
  readonly open: boolean;
  readonly target: ScheduleRemovalTarget | null;
  readonly onClose: () => void;
  readonly onSubmit: (id: string) => Promise<void>;
  readonly title: ReactNode;
  readonly description: ReactNode;
  readonly submitLabel: string;
  readonly submitVariant?: 'default' | 'destructive';
  readonly summaryTitle?: ReactNode;
  readonly rangeLabel: string;
  readonly notesLabel: string;
  readonly resourceLabel?: string | null;
}

export function ScheduleRemovalDialog({
  open,
  target,
  onClose,
  onSubmit,
  title,
  description,
  submitLabel,
  submitVariant = 'default',
  summaryTitle,
  rangeLabel,
  notesLabel,
  resourceLabel,
}: ScheduleRemovalDialogProps): React.JSX.Element | null {
  const commonT = useTranslations('common');
  const locale = useResolvedLocale();
  const { formatCalendarDateLong } = useFormatting();
  const { isSubmitting, error, confirmRemoval } = useConfirmRemoval({
    onClose,
    onSubmit,
    getErrorMessage: (err) => resolveErrorMessageFromApiError(err, locale),
  });

  // The page clears the target as it closes the dialog; the last one is kept while the dialog leaves.
  const removalTarget = useRetainedValue(target);
  if (!removalTarget) return null;
  const removalId = removalTarget.id;
  const dateLabel = formatCalendarDateLong(new Date(`${removalTarget.date}T00:00:00Z`));

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await confirmRemoval(removalId);
  }

  return (
    <BookingActionSheetShell
      open={open}
      title={title}
      description={description}
      onClose={onClose}
      onSubmit={handleSubmit}
      cancelLabel={commonT('cancel')}
      submitLabel={submitLabel}
      submitVariant={submitVariant}
      submitDisabled={isSubmitting}
      error={error}
    >
      <ScheduleRemovalSummary
        title={summaryTitle}
        dateLabel={dateLabel}
        rangeLabel={rangeLabel}
        notesLabel={notesLabel}
        notes={removalTarget.notes}
        resourceLabel={resourceLabel}
      />
    </BookingActionSheetShell>
  );
}
