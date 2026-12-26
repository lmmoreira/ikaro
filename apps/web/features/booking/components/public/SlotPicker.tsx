'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AvailableSlot } from '@ikaro/types';
import { isSlotBookable } from '@/features/booking/model/booking-window';
import {
  fetchAvailability,
  type AvailabilitySelection,
} from '@/features/platform/hotsite/api/schedule';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { cn } from '@/shared/utils/cn';
import { PickerLoadError } from './PickerLoadError';
import { SlotPickerView, type SlotPickerViewStatus } from './SlotPickerView';

interface SlotPickerProps {
  readonly slug: string;
  readonly serviceIds: readonly string[];
  readonly date: string;
  readonly selectedSlot: AvailableSlot | null;
  readonly onSelectSlot: (slot: AvailableSlot) => void;
  readonly resourceSelections?: readonly AvailabilitySelection[];
  readonly durationMinutes?: number;
  readonly minBookingAdvanceHours?: number;
  /** Marks (does not hide) a slot starting inside this many hours — the staff flow's notice dot. */
  readonly noticeMarkerHours?: number;
  readonly variant?: 'hotsite' | 'dashboard';
}

export function SlotPicker({
  slug,
  serviceIds,
  date,
  selectedSlot,
  onSelectSlot,
  resourceSelections,
  durationMinutes,
  minBookingAdvanceHours = 0,
  noticeMarkerHours = 0,
  variant = 'hotsite',
}: SlotPickerProps): React.JSX.Element {
  const t = useTranslations('booking');
  const { formatTime } = useFormatting();
  const [result, setResult] = useState<{ date: string; slots: AvailableSlot[] } | null>(null);
  const [errorDate, setErrorDate] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;

    fetchAvailability(slug, date, serviceIds, { resourceSelections, durationMinutes })
      .then((response) => {
        // A slot inside the minimum notice is not bookable — the backend would reject it — so it
        // is never offered.
        const now = new Date();
        const slots = response.slots.filter((slot) =>
          isSlotBookable(slot.startsAt, now, minBookingAdvanceHours),
        );
        if (!cancelled) setResult({ date, slots });
      })
      .catch(() => {
        if (!cancelled) setErrorDate(date);
      });

    return () => {
      cancelled = true;
    };
  }, [
    slug,
    date,
    serviceIds,
    resourceSelections,
    durationMinutes,
    minBookingAdvanceHours,
    retryCount,
  ]);

  const handleRetry = useCallback(() => {
    setErrorDate(null);
    setResult(null);
    setRetryCount((c) => c + 1);
  }, []);

  if (variant === 'dashboard') {
    const slots = result?.date === date ? result.slots : [];
    return (
      <SlotPickerView
        status={getViewStatus(errorDate === date, result?.date === date)}
        slots={slots}
        selectedSlot={selectedSlot}
        onSelectSlot={onSelectSlot}
        onRetry={handleRetry}
        noticeStarts={
          new Set(slots.filter((s) => isWithinNotice(s, noticeMarkerHours)).map((s) => s.startsAt))
        }
      />
    );
  }

  if (errorDate === date) {
    return (
      <PickerLoadError
        message={t('slotPicker.loadError')}
        onRetry={handleRetry}
        retryLabel={t('errors.tryAgain')}
        variant={variant}
      />
    );
  }

  if (result?.date !== date) {
    return <p>{t('slotPicker.loading')}</p>;
  }

  const { slots } = result;

  if (slots.length === 0) {
    return (
      <output
        data-testid="slot-picker-empty"
        className="flex items-start gap-2.5 border border-amber-300 bg-amber-50 p-3"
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
          className="mt-0.5 shrink-0 text-amber-600"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
        <span className="text-sm font-medium text-amber-700">{t('slotPicker.noSlots')}</span>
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
            {isWithinNotice(slot, noticeMarkerHours) && (
              <span
                aria-hidden="true"
                data-testid="within-notice-dot"
                className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

// A slot that starts inside the business's minimum notice: only staff can book it (the backend
// skips that one rule for them), so the staff flow marks it with a dot.
function isWithinNotice(slot: AvailableSlot, noticeMarkerHours: number): boolean {
  return noticeMarkerHours > 0 && !isSlotBookable(slot.startsAt, new Date(), noticeMarkerHours);
}

function getViewStatus(failed: boolean, loaded: boolean): SlotPickerViewStatus {
  if (failed) return 'error';
  return loaded ? 'ready' : 'loading';
}

function getSlotButtonClassName(isSelected: boolean): string {
  if (isSelected) {
    return 'border-blue-600 bg-blue-600 text-white shadow-[0_1px_2px_rgba(37,99,235,0.18)]';
  }

  return 'border-[var(--ba-secondary,rgb(191,219,254))] bg-[var(--ba-secondary,rgb(239,246,255))] text-[var(--ba-primary,#1d4ed8)] hover:bg-blue-50';
}
