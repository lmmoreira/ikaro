import type { DateFormat } from '@ikaro/i18n';

export type { DateFormat };

export function formatTime(
  date: Date,
  locale: string,
  timezone: string,
  format: '24h' | '12h',
): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
    hour12: format === '12h',
  }).format(date);
}

export function formatDate(date: Date, timezone: string, dateFormat: DateFormat): string {
  const formatter = new Intl.DateTimeFormat('en', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  const { year, month, day } = parts;

  if (dateFormat === 'MM/DD/YYYY') return `${month}/${day}/${year}`;
  if (dateFormat === 'YYYY-MM-DD') return `${year}-${month}-${day}`;
  return `${day}/${month}/${year}`; // DD/MM/YYYY default
}

function formatLongDay(date: Date, locale: string, timeZone: string): string {
  const formatted = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone,
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

// The long date of an INSTANT (a booking's start, a deadline), in the tenant's time zone — the same
// zone formatTime() uses, so a date and a time printed side by side always describe the same moment.
// Upper-cases the first letter — match that when asserting this in tests. For a calendar day with no
// time ("2026-06-18" parsed by utcDateFromISO), use formatCalendarDateLong instead.
export function formatDateLong(date: Date, locale: string, timezone: string): string {
  return formatLongDay(date, locale, timezone);
}

// The long date of a CALENDAR DAY: a Date that is UTC midnight standing in for "that day" (built by
// utcDateFromISO / parseDateKey), which has no time zone of its own. Pins UTC so the day never
// shifts with the viewer's or the tenant's offset. Never pass a real instant: use formatDateLong.
export function formatCalendarDateLong(date: Date, locale: string): string {
  return formatLongDay(date, locale, 'UTC');
}

function formatMonthName(date: Date, locale: string): string {
  const month = new Intl.DateTimeFormat(locale, { month: 'long' }).format(date);
  return month.charAt(0).toUpperCase() + month.slice(1);
}

export function formatMonthYear(date: Date, locale: string): string {
  return `${formatMonthName(date, locale)} ${date.getFullYear()}`;
}

// Month and year of a calendar day (a `DATE` such as a charge's `periodStart`), read in UTC. Feed it
// `utcDateFromISO(day)`: `formatMonthYear` reads the runtime's local month, which shows "Outubro" for
// `2026-11-01` in São Paulo and renders differently on a UTC server than in the browser.
export function formatCalendarMonthYear(date: Date, locale: string): string {
  const month = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(date);
  return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${date.getUTCFullYear()}`;
}

// Label for a visible period: "Outubro 2026", "Outubro – Novembro 2026" or
// "Dezembro 2026 – Janeiro 2027" depending on how many months/years it spans.
export function formatMonthYearRange(start: Date, end: Date, locale: string): string {
  if (start.getFullYear() !== end.getFullYear()) {
    return `${formatMonthYear(start, locale)} – ${formatMonthYear(end, locale)}`;
  }
  if (start.getMonth() !== end.getMonth()) {
    return `${formatMonthName(start, locale)} – ${formatMonthYear(end, locale)}`;
  }
  return formatMonthYear(start, locale);
}
