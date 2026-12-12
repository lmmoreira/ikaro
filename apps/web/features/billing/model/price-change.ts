// Display rules of the owner's price screens (M26-S42, UC-112). Every one is a hint: the backend owns
// the notice rule, the rounding and the preview hash, and answers its typed `422` / `409` itself.

// 30 days of notice plus the 10 days the charge is issued ahead (`PRICE_CHANGE_MIN_NOTICE_DAYS` and
// `CHARGE_ISSUE_LEAD_DAYS` on the backend). A decrease needs only a future date.
export const PRICE_INCREASE_MIN_DAYS = 40;

// Each new amount is rounded half-up to a multiple of this many minor units. `1` is the exact
// percentage to the cent and the default; the other two are whole dimes and whole reais.
export const ROUND_TO_MINOR_OPTIONS = [1, 10, 100] as const;
export type RoundToMinor = (typeof ROUND_TO_MINOR_OPTIONS)[number];
export const DEFAULT_ROUND_TO_MINOR: RoundToMinor = 1;

const DAY_MS = 24 * 60 * 60 * 1000;

// `YYYY-MM-DD` plus whole days, in UTC (a calendar day has no zone, so there is no DST to trip on).
export function addCalendarDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const base = Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1);
  return new Date(base + days * DAY_MS).toISOString().slice(0, 10);
}

// The earliest date the form hints for a change: 40 days out for an increase, tomorrow for a decrease.
export function earliestEffectiveDate(today: string, isIncrease: boolean): string {
  return addCalendarDays(today, isIncrease ? PRICE_INCREASE_MIN_DAYS : 1);
}

// The sign of a percentage, read from the field's text: `null` until it is a usable non-zero number.
export function parsePercent(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() === '' || !Number.isFinite(value) || value === 0 ? null : value;
}

// A major-unit amount typed as text ("49,90") to minor units, or `null` when it is not a positive
// amount with at most two decimals.
export function parseAmountToMinor(text: string): number | null {
  const normalized = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const minor = Math.round(Number(normalized) * 100);
  return minor > 0 ? minor : null;
}

// The currency a country sells in. The "new price" form offers only the matching one, so the pair can
// never be chosen wrong (`422 BILLING_PRICE_CURRENCY_MISMATCH` stays reachable only by a stale form).
export const COUNTRY_CURRENCIES: Readonly<Record<string, string>> = { BR: 'BRL', US: 'USD' };

export function currencyOfCountry(countryCode: string): string | null {
  return COUNTRY_CURRENCIES[countryCode] ?? null;
}
