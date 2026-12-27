// The decisions behind the tenant-purge assertions (M27-S24), kept free of the browser, the database
// and the E2E environment so a unit spec runs them (`purge-checks.spec.ts`). `purge-seed.ts` and
// `purge-assertions.ts` do the I/O and call these.

export const PRIVATE_BUCKET = process.env.GCS_BUCKET_NAME ?? 'ikaro-local';
export const PUBLIC_BUCKET = process.env.GCS_PUBLIC_BUCKET_NAME ?? 'ikaro-local-public';

// The tenant's own prefix in the private bucket and in the public one, and the upload staging area
// (`tmp/<tenant>/`, private bucket only), each in the bucket its path lives in
// (`docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md`, STORAGE).
export function storageObjectsOf(tenantId: string): ReadonlyArray<{
  readonly bucket: string;
  readonly name: string;
}> {
  return [
    { bucket: PRIVATE_BUCKET, name: `tenants/${tenantId}/e2e-purge/private.txt` },
    { bucket: PUBLIC_BUCKET, name: `tenants/${tenantId}/e2e-purge/public.txt` },
    { bucket: PRIVATE_BUCKET, name: `tmp/${tenantId}/e2e-purge/staged.txt` },
  ];
}

// A storage lookup answers "found" or "not found". Any other status (403, 503) is a failed lookup,
// and a failed lookup is never proof that an object was erased.
export function objectExistsFromStatus(status: number): boolean {
  if (status >= 200 && status < 300) return true;
  if (status === 404) return false;
  throw new Error(`the storage lookup answered ${status}, neither "found" nor "not found"`);
}

// Billing keeps its fiscal and ledger rows and the shared infrastructure tables keep the purge's own
// bookkeeping; every other schema is erased.
export const KEPT_SCHEMAS: ReadonlySet<string> = new Set(['billing', 'shared']);

export function erasedTablesHoldingRows(counts: Readonly<Record<string, number>>): string[] {
  return Object.entries(counts)
    .filter(([table, rows]) => !KEPT_SCHEMAS.has(table.split('.')[0]) && rows > 0)
    .map(([table]) => table);
}

// Every table of an erased schema must hold a row before the purge or be listed here with the reason
// the E2E seed cannot fill it, so an emptiness check afterwards can never pass because a table was
// never seeded. A table in neither place fails the guard: a new table is either seeded or listed.
const FLAT_SERVICE = 'the E2E seed books a flat service with no resources, legs or intake form';
const NO_RECURRING_OR_ALERT =
  'the seed has no recurring reservation, closure, opening or availability alert (their routes need their own setup; the integration spec seeds them)';
const NEEDS_LLM_PROVIDER =
  'a chatbot session needs the language-model provider; the integration spec seeds it';
const NEEDS_TURNSTILE_FORM =
  'a lead-form submission needs a Turnstile challenge and a configured form; the integration spec seeds it';

export const NOT_SEEDED_AT_E2E: Readonly<Record<string, string>> = {
  'booking.service_resource_requirements': FLAT_SERVICE,
  'booking.service_resource_requirement_pool': FLAT_SERVICE,
  'booking.service_legs': FLAT_SERVICE,
  'booking.service_leg_resource_requirements': FLAT_SERVICE,
  'booking.service_leg_resource_requirement_pool': FLAT_SERVICE,
  'booking.service_class_resource_pool': FLAT_SERVICE,
  'booking.service_booking_intake_schema': FLAT_SERVICE,
  'booking.booking_attendees': 'the seeded booking has one customer and no extra attendees',
  'booking.booking_quote_revisions': 'the seeded booking is never re-quoted',
  'booking.schedule_closures': NO_RECURRING_OR_ALERT,
  'booking.schedule_openings': NO_RECURRING_OR_ALERT,
  'booking.recurring_booking_schedules': NO_RECURRING_OR_ALERT,
  'booking.recurring_booking_schedule_resource_assignments': NO_RECURRING_OR_ALERT,
  'booking.future_commitment_exceptions': NO_RECURRING_OR_ALERT,
  'booking.availability_alerts': NO_RECURRING_OR_ALERT,
  'booking.availability_alert_notification_attempts': NO_RECURRING_OR_ALERT,
  'loyalty.loyalty_redemptions':
    'a redemption needs a customer to reach the points threshold; the seed earns one entry only',
  'platform.chatbot_sessions': NEEDS_LLM_PROVIDER,
  'platform.chatbot_messages': NEEDS_LLM_PROVIDER,
  'platform.lead_form_configs': NEEDS_TURNSTILE_FORM,
  'platform.lead_form_submissions': NEEDS_TURNSTILE_FORM,
  'platform.lead_form_submission_question_refs': NEEDS_TURNSTILE_FORM,
  'platform.lead_form_answers': NEEDS_TURNSTILE_FORM,
};

export function unseededAndUnlisted(
  counts: Readonly<Record<string, number>>,
  notSeeded: Readonly<Record<string, string>> = NOT_SEEDED_AT_E2E,
): string[] {
  return Object.entries(counts)
    .filter(
      ([table, rows]) =>
        !KEPT_SCHEMAS.has(table.split('.')[0]) && rows === 0 && !(table in notSeeded),
    )
    .map(([table]) => table);
}

// The ids of the Billing rows the purge keeps (fiscal retention), read before the purge.
export interface KeptBillingRows {
  readonly charges: readonly string[];
  readonly chargeLines: readonly string[];
}

export function missingKeptRows(before: KeptBillingRows, after: KeptBillingRows): string[] {
  const missing = (kind: string, expected: readonly string[], found: readonly string[]) =>
    expected.filter((id) => !found.includes(id)).map((id) => `${kind} ${id}`);
  return [
    ...missing('charge', before.charges, after.charges),
    ...missing('charge line', before.chargeLines, after.chargeLines),
  ];
}

// A tenant's own date format, written the way the billing page writes an instant: the calendar day
// in the tenant's time zone (`formatDate` in `shared/lib/formatting/format-time.ts`).
export function formatTenantDate(
  isoInstant: string,
  timeZone: string,
  format: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD',
): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date(isoInstant))
      .map((part) => [part.type, part.value]),
  );
  const { year, month, day } = parts;
  if (format === 'MM/DD/YYYY') return `${month}/${day}/${year}`;
  if (format === 'YYYY-MM-DD') return `${year}-${month}-${day}`;
  return `${day}/${month}/${year}`;
}

const DAY_MS = 86_400_000;

// `later` is at least `days` after `earlier`: read from stored timestamps, so a check is about what
// happened and never about an absence that could simply not have been observed yet.
export function atLeastDaysAfter(earlier: string, later: string, days: number): boolean {
  return Date.parse(later) - Date.parse(earlier) >= days * DAY_MS;
}
