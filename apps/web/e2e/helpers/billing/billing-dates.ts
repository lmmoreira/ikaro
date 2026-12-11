// The calendar arithmetic behind the clock recipes, kept pure so a unit spec runs it without a stack.
// "Today" is the tenant's own calendar day, computed the way the app does (the subscription's
// timezone), never the runner's: the two differ for hours every day
// (`docs/ENGINEERING_RULES_TESTING.md` § An E2E test that computes "today" itself).

const DAY_MS = 24 * 60 * 60 * 1000;

// `YYYY-MM-DD` of an instant in a timezone.
export function localDateAt(instantMs: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(instantMs));
}

// Whole calendar days from `nowMs`'s local day to `targetDate` (`YYYY-MM-DD`); negative when the
// target is already past. Advancing the dev clock by exactly that many days keeps the local time of
// day, so the clock lands on `targetDate` at the same local time it has now.
export function daysUntilLocalDate(targetDate: string, nowMs: number, timeZone: string): number {
  const today = localDateAt(nowMs, timeZone);
  return Math.round(
    (Date.parse(`${targetDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS,
  );
}

// The local calendar day (`YYYY-MM-DD`) of an ISO instant such as `trialEndsAt`.
export function localDateOfInstant(iso: string, timeZone: string): string {
  return localDateAt(Date.parse(iso), timeZone);
}
