'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AvailableSlot } from '@ikaro/types';
import { isSlotBookable } from '@/features/booking/model/booking-window';
import {
  fetchAvailability,
  type AvailabilitySelection,
} from '@/features/platform/hotsite/api/schedule';
import { SlotPickerHotsiteView } from './SlotPickerHotsiteView';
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

  // The two looks are separate implementations: the dashboard look is drawn by classes, the tenant
  // hotsite look by the tenant's `--ba-*` tokens. This component owns the fetch and the clock.
  const View = variant === 'dashboard' ? SlotPickerView : SlotPickerHotsiteView;
  const slots = result?.date === date ? result.slots : [];
  return (
    <View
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

// A slot that starts inside the business's minimum notice: only staff can book it (the backend
// skips that one rule for them), so the staff flow marks it with a dot.
function isWithinNotice(slot: AvailableSlot, noticeMarkerHours: number): boolean {
  return noticeMarkerHours > 0 && !isSlotBookable(slot.startsAt, new Date(), noticeMarkerHours);
}

function getViewStatus(failed: boolean, loaded: boolean): SlotPickerViewStatus {
  if (failed) return 'error';
  return loaded ? 'ready' : 'loading';
}
