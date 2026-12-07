'use client';

import { Textarea } from '@/shared/components/ui/textarea';
import { useState, type SubmitEvent, useId } from 'react';
import { useTranslations } from 'next-intl';
import { BookingActionSheetShell } from './BookingActionSheetShell';
import { Label } from '@/shared/components/ui/label';

interface AdminCancelBookingSheetProps {
  readonly open: boolean;
  readonly isSubmitting: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (reason?: string) => Promise<void>;
}

export function AdminCancelBookingSheet({
  open,
  isSubmitting,
  onClose,
  onSubmit,
}: AdminCancelBookingSheetProps): React.JSX.Element | null {
  const fieldId = useId();
  const t = useTranslations('dashboard.bookingDetail');
  const commonT = useTranslations('common');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    try {
      await onSubmit(reason.trim() || undefined);
      onClose();
    } catch {
      setError(t('cancelError'));
    }
  }

  return (
    <BookingActionSheetShell
      title={t('cancelSheetTitle')}
      description={t('cancelSheetDescription')}
      onClose={onClose}
      onSubmit={handleSubmit}
      cancelLabel={commonT('back')}
      submitLabel={t('submitCancel')}
      submitDisabled={isSubmitting}
      error={error}
    >
      <div className="block">
        <Label htmlFor={fieldId}>
          {t('reasonLabel')} <span className="font-normal text-gray-400">({t('optional')})</span>
        </Label>
        <Textarea
          id={fieldId}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={200}
          rows={5}
          placeholder={t('cancelPlaceholder')}
        />
      </div>

      <div className="mt-2 flex items-center justify-between text-xs text-gray-400">
        <span>{t('optional')}</span>
        <span>{reason.trim().length} / 200</span>
      </div>
    </BookingActionSheetShell>
  );
}
