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

// The tables the E2E seed reaches through the product's own routes. Each must hold a row before the
// purge, so an emptiness check afterwards can never pass because the seed silently stopped working.
// A table the runner has no route to seed (chatbot, lead form) is covered by the spanning
// integration spec, which checks every table of the migrated schema against its own seeded-or-listed
// guard.
export const SEEDED_AT_E2E: readonly string[] = [
  'booking.services',
  'booking.bookings',
  'booking.booking_lines',
  'customer.customers',
  'staff.staff',
  'platform.hotsite_configs',
  'loyalty.loyalty_entries',
  'notification.notification_logs',
];

export function unseededTables(
  counts: Readonly<Record<string, number>>,
  required: readonly string[] = SEEDED_AT_E2E,
): string[] {
  return required.filter((table) => (counts[table] ?? 0) === 0);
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
