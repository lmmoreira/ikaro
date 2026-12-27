'use client';

import { Fragment, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { DaySummary } from '@ikaro/types';
import { BRANDED_FIXED_COLOURS } from '@/shared/components/hotsite/branded-fixed-colours';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { isMonthStart } from '@/features/booking/model/day-strip';
import { cn } from '@/shared/utils/cn';
import { dayCarouselLabel, dayNumber, monthMarkerLabel } from '@/shared/lib/formatting/date-utils';
import type { AvailabilityCarouselViewStatus } from './AvailabilityCarouselView';

const SCROLL_AMOUNT_PX = 240;

interface AvailabilityCarouselHotsiteViewProps {
  readonly status: AvailabilityCarouselViewStatus;
  readonly days: readonly DaySummary[];
  readonly selectedDate: string | null;
  readonly onSelectDate: (date: string) => void;
  readonly onRetry: () => void;
}

// The day strip of the tenant hotsite look (the public booking page): pure, every state comes in
// through props, and it is drawn by the tenant's `--ba-*` tokens, never a dashboard token. The
// dashboard look is `AvailabilityCarouselView`; the two are separate implementations because a
// component never reads both branding systems (`.copilot/context.md` §7, Web styling boundary).
export function AvailabilityCarouselHotsiteView({
  status,
  days,
  selectedDate,
  onSelectDate,
  onRetry,
}: AvailabilityCarouselHotsiteViewProps): React.JSX.Element {
  const t = useTranslations('booking');
  const locale = useLocale();
  const scrollRef = useRef<HTMLDivElement>(null);

  function scrollBy(amount: number): void {
    scrollRef.current?.scrollBy({ left: amount, behavior: 'smooth' });
  }

  if (status === 'error') {
    return (
      <BrandedFeedbackMessage
        title={t('availability.loadError')}
        onRetry={onRetry}
        retryLabel={t('errors.tryAgain')}
      />
    );
  }

  if (status === 'loading') {
    return <p>{t('availability.loading')}</p>;
  }

  const fullyBooked = days.every((d) => !d.available);

  return (
    <div>
      <div data-testid="day-strip" className="flex items-center gap-2">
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
            scroll region (axe `scrollable-region-focusable`), so the days wrap instead. `relative`
            makes the strip the containing block of the days' `sr-only` month text, so the scroll
            clips it: otherwise the text of a day scrolled out of view widens the page. */}
        <div
          ref={scrollRef}
          className={cn(
            'relative flex min-w-0 gap-2 py-1',
            fullyBooked ? 'flex-wrap' : 'overflow-x-auto scroll-smooth',
          )}
        >
          {days.map((day, index) => (
            <Fragment key={day.date}>
              {isMonthStart(days, index) && (
                <MonthMarker
                  label={monthMarkerLabel(
                    day.date,
                    locale,
                    day.date.slice(0, 4) !== days[0].date.slice(0, 4),
                  )}
                  isFirst={index === 0}
                />
              )}
              <button
                type="button"
                disabled={!day.available}
                onClick={() => onSelectDate(day.date)}
                data-testid="day-option"
                data-date={day.date}
                aria-pressed={day.date === selectedDate}
                className="flex shrink-0 flex-col items-center border px-4 py-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                style={{
                  borderRadius: 'var(--ba-radius)',
                  backgroundColor: getDayBackgroundColor(day.date === selectedDate),
                  borderColor: getDayBorderColor(day.date === selectedDate),
                  color: getDayTextColor(day.date === selectedDate),
                  boxShadow: getDayBoxShadow(day.date === selectedDate),
                }}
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
          ))}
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
          <BrandedFeedbackMessage title={t('availability.noSlots')} />
        </div>
      )}
    </div>
  );
}

// Month context for a long strip: only existing tenant tokens (no opacity, so its contrast is the
// tenant's own text contrast).
function MonthMarker({
  label,
  isFirst,
}: {
  readonly label: string;
  readonly isFirst: boolean;
}): React.JSX.Element {
  const textColor = 'text-[var(--ba-text)]';
  const dividerColor = 'border-[var(--ba-secondary)]';
  return (
    <span
      data-testid="month-marker"
      aria-hidden="true"
      className={cn(
        'flex shrink-0 flex-col justify-end pb-1 text-[0.7rem] font-bold uppercase tracking-wide',
        textColor,
        !isFirst && ['border-l pl-2', dividerColor],
      )}
    >
      {label}
    </span>
  );
}

function getDayBackgroundColor(isSelected: boolean): string {
  return isSelected ? 'var(--ba-primary, #2563eb)' : 'var(--ba-secondary, rgb(239 246 255))';
}

function getDayBorderColor(isSelected: boolean): string {
  return isSelected ? 'var(--ba-primary, #2563eb)' : 'var(--ba-secondary, rgb(191 219 254))';
}

function getDayTextColor(isSelected: boolean): string {
  return isSelected ? 'var(--ba-btn-text, #ffffff)' : 'var(--ba-primary, #1d4ed8)';
}

function getDayBoxShadow(isSelected: boolean): string {
  return isSelected ? BRANDED_FIXED_COLOURS.selectedDayShadow : 'none';
}
