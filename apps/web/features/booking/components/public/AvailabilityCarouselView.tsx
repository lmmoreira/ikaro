'use client';

import { Fragment, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { DaySummary } from '@ikaro/types';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { cn } from '@/shared/utils/cn';
import { dayCarouselLabel, dayNumber, monthMarkerLabel } from '@/shared/lib/formatting/date-utils';

const SCROLL_AMOUNT_PX = 240;

export type AvailabilityCarouselViewStatus = 'loading' | 'error' | 'ready';

interface AvailabilityCarouselViewProps {
  readonly status: AvailabilityCarouselViewStatus;
  readonly days: readonly DaySummary[];
  readonly selectedDate: string | null;
  readonly onSelectDate: (date: string) => void;
  readonly onRetry: () => void;
}

// A marker opens the strip and every month boundary; the comparison is on the ISO string, never a
// Date round-trip, so it cannot shift with the runtime's offset.
export function isMonthStart(days: readonly DaySummary[], index: number): boolean {
  return index === 0 || days[index].date.slice(0, 7) !== days[index - 1].date.slice(0, 7);
}

// The day strip of the dashboard look (staff and customer reschedule, staff new booking): pure,
// every state comes in through props. It draws classes only and never reads a tenant branding
// variable; the tenant hotsite look stays in `AvailabilityCarousel`.
export function AvailabilityCarouselView({
  status,
  days,
  selectedDate,
  onSelectDate,
  onRetry,
}: AvailabilityCarouselViewProps): React.JSX.Element {
  const t = useTranslations('booking');
  const locale = useLocale();
  const scrollRef = useRef<HTMLDivElement>(null);

  function scrollBy(amount: number): void {
    scrollRef.current?.scrollBy({ left: amount, behavior: 'smooth' });
  }

  if (status === 'error') {
    return (
      <FeedbackMessage
        title={t('availability.loadError')}
        onRetry={onRetry}
        retryLabel={t('errors.tryAgain')}
      />
    );
  }

  if (status === 'loading') {
    return <p>{t('availability.loading')}</p>;
  }

  const fullyBooked = days.every((day) => !day.available);

  return (
    <div>
      <div data-testid="day-strip" className="flex items-center justify-center gap-2">
        {!fullyBooked && (
          <button
            type="button"
            aria-label={t('availability.previousDays')}
            onClick={() => scrollBy(-SCROLL_AMOUNT_PX)}
            className="hidden shrink-0 sm:block"
          >
            <ChevronLeft />
          </button>
        )}

        {/* With no enabled day there is nothing to scroll to and nothing a keyboard could focus in a
            scroll region (axe `scrollable-region-focusable`), so the days wrap instead. */}
        <div
          ref={scrollRef}
          // `relative` makes the strip the containing block of the days' `sr-only` month text, so
          // the scroll clips it: otherwise the text of a day scrolled out of view widens the page.
          className={cn(
            'relative flex min-w-0 gap-2 py-1',
            fullyBooked ? 'flex-wrap justify-center' : 'overflow-x-auto scroll-smooth',
          )}
        >
          {days.map((day, index) => {
            const isSelected = day.date === selectedDate;
            return (
              <Fragment key={day.date}>
                {isMonthStart(days, index) && (
                  <span
                    data-testid="month-marker"
                    aria-hidden="true"
                    className={cn(
                      'flex shrink-0 flex-col justify-end pb-1 text-[0.7rem] font-bold uppercase tracking-wide text-gray-500',
                      index !== 0 && 'border-l border-gray-200 pl-2',
                    )}
                  >
                    {monthMarkerLabel(
                      day.date,
                      locale,
                      day.date.slice(0, 4) !== days[0].date.slice(0, 4),
                    )}
                  </span>
                )}
                <button
                  type="button"
                  disabled={!day.available}
                  onClick={() => onSelectDate(day.date)}
                  data-testid="day-option"
                  data-date={day.date}
                  aria-pressed={isSelected}
                  className={cn(
                    'flex shrink-0 flex-col items-center rounded-xl border px-4 py-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    isSelected
                      ? 'border-blue-600 bg-blue-600 text-white shadow-[0_1px_2px_rgba(37,99,235,0.18)]'
                      : 'border-blue-200 bg-white text-blue-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
                  )}
                >
                  <span className="text-xs">
                    {dayCarouselLabel(day.date, index, locale, t('availability.today'))}
                  </span>
                  <span className="text-lg font-semibold">{dayNumber(day.date)}</span>
                  {/* The marker above is aria-hidden; this keeps the month in the pill's accessible
                      name without replacing its visible text (WCAG label-in-name). */}
                  <span className="sr-only">{monthMarkerLabel(day.date, locale, false)}</span>
                </button>
              </Fragment>
            );
          })}
        </div>

        {!fullyBooked && (
          <button
            type="button"
            aria-label={t('availability.nextDays')}
            onClick={() => scrollBy(SCROLL_AMOUNT_PX)}
            className="hidden shrink-0 sm:block"
          >
            <ChevronRight />
          </button>
        )}
      </div>

      {fullyBooked && (
        <div className="mt-3" data-testid="fully-booked-message">
          <FeedbackMessage title={t('availability.noSlots')} />
        </div>
      )}
    </div>
  );
}
