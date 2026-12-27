'use client';

import { useCallback, useEffect, useState } from 'react';
import { AvailabilityCarouselHotsiteView } from './AvailabilityCarouselHotsiteView';
import {
  AvailabilityCarouselView,
  type AvailabilityCarouselViewStatus,
} from './AvailabilityCarouselView';
import type { DaySummary } from '@ikaro/types';
import {
  fetchAvailabilitySummary,
  type AvailabilitySelection,
} from '@/features/platform/hotsite/api/schedule';
import {
  addIsoDays,
  earliestBookableDate,
  tenantToday,
} from '@/features/booking/model/booking-window';

interface AvailabilityCarouselProps {
  readonly slug: string;
  readonly serviceIds: readonly string[];
  readonly selectedDate: string | null;
  readonly onSelectDate: (date: string) => void;
  readonly carouselDays: number;
  readonly maxBookingAdvanceDays: number;
  readonly minBookingAdvanceHours?: number;
  readonly timezone: string;
  readonly resourceSelections?: readonly AvailabilitySelection[];
  readonly durationMinutes?: number;
  readonly variant?: 'hotsite' | 'dashboard';
}

export function AvailabilityCarousel({
  slug,
  serviceIds,
  selectedDate,
  onSelectDate,
  carouselDays,
  maxBookingAdvanceDays,
  minBookingAdvanceHours = 0,
  timezone,
  resourceSelections,
  durationMinutes,
  variant = 'hotsite',
}: AvailabilityCarouselProps): React.JSX.Element {
  const [days, setDays] = useState<DaySummary[] | null>(null);
  const [error, setError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;

    // The tenant's calendar day, the same boundary the backend's booking-window rule uses. A day
    // that falls before the first one the minimum notice leaves stays in the strip (the labels
    // are positional, "today" first) but is shown unavailable.
    const now = new Date();
    const from = tenantToday(now, timezone);
    const to = addIsoDays(from, Math.min(carouselDays, maxBookingAdvanceDays) - 1);
    const earliest = earliestBookableDate(now, minBookingAdvanceHours, timezone);

    fetchAvailabilitySummary(slug, from, to, serviceIds, { resourceSelections, durationMinutes })
      .then((result) => {
        if (!cancelled) {
          setDays(result.map((day) => (day.date < earliest ? { ...day, available: false } : day)));
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [
    slug,
    serviceIds,
    resourceSelections,
    durationMinutes,
    carouselDays,
    maxBookingAdvanceDays,
    minBookingAdvanceHours,
    timezone,
    retryCount,
  ]);

  const handleRetry = useCallback(() => {
    setError(false);
    setDays(null);
    setRetryCount((c) => c + 1);
  }, []);

  // The two looks are separate implementations: the dashboard look is drawn by classes, the tenant
  // hotsite look by the tenant's `--ba-*` tokens. This component owns the fetch and the clock.
  const View = variant === 'dashboard' ? AvailabilityCarouselView : AvailabilityCarouselHotsiteView;

  return (
    <View
      status={getViewStatus(error, days)}
      days={days ?? []}
      selectedDate={selectedDate}
      onSelectDate={onSelectDate}
      onRetry={handleRetry}
    />
  );
}

function getViewStatus(error: boolean, days: DaySummary[] | null): AvailabilityCarouselViewStatus {
  if (error) return 'error';
  return days ? 'ready' : 'loading';
}
