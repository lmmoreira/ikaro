'use client';

import type React from 'react';
import { useTranslations } from 'next-intl';
import type {
  AvailableSlot,
  HotsiteServiceResourceOptionsRequirement,
  HotsiteServiceResponse,
} from '@ikaro/types';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { composeBasket, type ChosenDuration } from '@/features/booking/model/basket-lines';
import { useBasketTotalText } from '@/features/booking/hooks/useBasketText';
import { BasketLines } from './BasketLines';
import type { ResourcePick } from '@/features/booking/model/resource-picks';

interface BookingSummaryCardProps {
  readonly services: readonly HotsiteServiceResponse[];
  readonly selectedServiceIds: readonly string[];
  readonly selectedDate: string;
  readonly selectedSlot: AvailableSlot;
  readonly picks?: readonly ResourcePick[];
  readonly requirements?: readonly HotsiteServiceResourceOptionsRequirement[];
  /** The customer-selected duration (with its quote): the total follows it once quoted. */
  readonly duration?: ChosenDuration | null;
}

const labelStyle: React.CSSProperties = { color: 'var(--ba-text)', opacity: 0.7 };

export function BookingSummaryCard({
  services,
  selectedServiceIds,
  selectedDate,
  selectedSlot,
  picks = [],
  requirements = [],
  duration = null,
}: BookingSummaryCardProps): React.JSX.Element {
  const t = useTranslations('booking');
  const { formatCalendarDateLong, formatTime } = useFormatting();
  const basket = composeBasket({
    services,
    serviceIds: selectedServiceIds,
    picks,
    requirements,
    duration,
    slotStart: new Date(selectedSlot.startsAt),
  });
  const totalText = useBasketTotalText(basket);
  const serviceLabel =
    basket.lines.length === 1 ? t('summary.serviceSingular') : t('summary.servicePlural');
  const date = formatCalendarDateLong(new Date(selectedDate + 'T00:00:00Z'));
  // One row per line whenever the basket holds more than one line (or a journey); a single plain
  // service keeps the compact name-and-total form.
  const rowPerLine = basket.hasJourney || basket.lines.length > 1;

  return (
    <div className="mt-6">
      <h3 className="mb-4 text-2xl font-bold" style={{ color: 'var(--ba-text)' }}>
        {t('summary.heading')}
      </h3>
      <div
        className="border p-4"
        style={{ borderRadius: 'var(--ba-radius)', borderColor: 'var(--ba-secondary)' }}
      >
        <p className="mb-1 text-sm font-medium" style={labelStyle}>
          {serviceLabel}
        </p>
        {rowPerLine ? (
          <BasketLines basket={basket} variant="summary" />
        ) : (
          basket.lines.map((line) => (
            <p key={line.serviceId} className="font-semibold" style={{ color: 'var(--ba-text)' }}>
              {line.name}
            </p>
          ))
        )}
        {!rowPerLine && (
          <p className="mt-0.5 text-sm" style={{ color: 'var(--ba-primary)' }}>
            {totalText}
          </p>
        )}

        <hr className="my-3.5" style={{ borderColor: 'var(--ba-secondary)' }} />

        <p className="mb-1" style={labelStyle}>
          {t('summary.dateTimeLabel')}
        </p>
        <p className="font-semibold" style={{ color: 'var(--ba-text)' }}>
          {`${date} · ${formatTime(new Date(selectedSlot.startsAt))} – ${formatTime(
            basket.hasJourney && basket.endsAt
              ? basket.endsAt
              : new Date(selectedSlot.appointmentEndsAt),
          )}`}
        </p>
        {rowPerLine && (
          <p className="mt-2 font-semibold" style={{ color: 'var(--ba-text)' }}>
            Total: {totalText}
          </p>
        )}
      </div>
    </div>
  );
}
