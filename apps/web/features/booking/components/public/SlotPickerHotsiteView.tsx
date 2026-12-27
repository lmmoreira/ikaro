'use client';

import { useTranslations } from 'next-intl';
import type { AvailableSlot } from '@ikaro/types';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { cn } from '@/shared/utils/cn';
import type { SlotPickerViewStatus } from './SlotPickerView';

interface SlotPickerHotsiteViewProps {
  readonly status: SlotPickerViewStatus;
  readonly slots: readonly AvailableSlot[];
  readonly selectedSlot: AvailableSlot | null;
  readonly onSelectSlot: (slot: AvailableSlot) => void;
  readonly onRetry: () => void;
  /** The `startsAt` of every slot that starts inside the minimum notice (the staff flow's dot). */
  readonly noticeStarts?: ReadonlySet<string>;
}

// The slot list of the tenant hotsite look (the public booking page): pure, every state comes in
// through props, and it is drawn by the tenant's `--ba-*` tokens, never a dashboard token. The
// dashboard look is `SlotPickerView`.
export function SlotPickerHotsiteView({
  status,
  slots,
  selectedSlot,
  onSelectSlot,
  onRetry,
  noticeStarts,
}: SlotPickerHotsiteViewProps): React.JSX.Element {
  const t = useTranslations('booking');
  const { formatTime } = useFormatting();

  if (status === 'error') {
    return (
      <BrandedFeedbackMessage
        title={t('slotPicker.loadError')}
        onRetry={onRetry}
        retryLabel={t('errors.tryAgain')}
      />
    );
  }

  if (status === 'loading') {
    return <p>{t('slotPicker.loading')}</p>;
  }

  if (slots.length === 0) {
    return (
      <output
        data-testid="slot-picker-empty"
        className="flex items-start gap-2.5 border border-[oklch(87.9%_0.169_91.605)] bg-[oklch(98.7%_0.022_95.277)] p-3"
        style={{ borderRadius: 'var(--ba-radius)' }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mt-0.5 shrink-0 text-[oklch(66.6%_0.179_58.318)]"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
        <span className="text-sm font-medium text-[oklch(55.5%_0.163_48.998)]">
          {t('slotPicker.noSlots')}
        </span>
      </output>
    );
  }

  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {slots.map((slot) => {
        const isSelected = selectedSlot?.startsAt === slot.startsAt;
        return (
          <button
            key={slot.startsAt}
            type="button"
            onClick={() => onSelectSlot(slot)}
            aria-pressed={isSelected}
            data-testid="time-slot"
            className={cn(
              'w-full border py-2 text-center text-sm font-medium transition-colors',
              getSlotButtonClassName(isSelected),
            )}
            style={{ borderRadius: 'var(--ba-radius)' }}
          >
            {formatTime(new Date(slot.startsAt))}–{formatTime(new Date(slot.appointmentEndsAt))}
            {noticeStarts?.has(slot.startsAt) && (
              <span
                aria-hidden="true"
                data-testid="within-notice-dot"
                className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[oklch(76.9%_0.188_70.08)]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

function getSlotButtonClassName(isSelected: boolean): string {
  if (isSelected) {
    return 'border-[oklch(54.6%_0.245_262.881)] bg-[oklch(54.6%_0.245_262.881)] text-[oklch(100%_0_0)] shadow-[0_1px_2px_rgba(37,99,235,0.18)]';
  }

  return 'border-[var(--ba-secondary,rgb(191,219,254))] bg-[var(--ba-secondary,rgb(239,246,255))] text-[var(--ba-primary,#1d4ed8)] hover:bg-[oklch(97%_0.014_254.604)]';
}
