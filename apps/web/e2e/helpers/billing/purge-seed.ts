import { request as playwrightRequest, type Browser, type Page } from '@playwright/test';
import { withClient } from '../db/e2e-db';
import { uniqueTestEmail } from '../auth';
import type { ProvisionedTenant } from './provisioning';
import {
  completeBooking,
  newActorPage,
  publishHotsiteWithEveryModule,
  seedBooking,
  seedService,
  seedStaffOfTenant,
  signInManager,
} from './tenant-seed';

// What the tenant-purge specs (M27-S24) seed so the erasure has something to erase in every context
// the product lets the runner reach through its real routes: a service, an approved and completed
// booking with its customer (so loyalty rows and notification logs exist), a staff member, the
// published hotsite, and objects in both storage buckets. Nothing is seeded by SQL except the
// optional blocker table of the failure spec.

const GCS = process.env.GCS_EMULATOR_HOST ?? 'http://localhost:4443';
export const PRIVATE_BUCKET = process.env.GCS_BUCKET_NAME ?? 'ikaro-local';
export const PUBLIC_BUCKET = process.env.GCS_PUBLIC_BUCKET_NAME ?? 'ikaro-local-public';

export interface SeededPurgeData {
  readonly managerPage: Page;
  readonly bookingId: string;
  readonly customerEmail: string;
  readonly staffEmail: string;
  readonly objectNames: readonly string[];
}

// The tenant's own prefix in the private bucket, and the upload staging area (`tmp/<tenant>/`), each
// in the bucket its path lives in (`docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md`, STORAGE).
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

// The GCS emulator is not the BFF, so these two calls use a request context of their own, like
// `backendCall` does for the backend.
async function putObject(bucket: string, name: string): Promise<void> {
  const context = await playwrightRequest.newContext();
  try {
    const response = await context.post(
      `${GCS}/upload/storage/v1/b/${bucket}/o?uploadType=media&name=${encodeURIComponent(name)}`,
      { headers: { 'Content-Type': 'text/plain' }, data: 'e2e purge seed' },
    );
    if (!response.ok()) throw new Error(`seeding ${bucket}/${name} failed: ${response.status()}`);
  } finally {
    await context.dispose();
  }
}

export async function objectExists(bucket: string, name: string): Promise<boolean> {
  const context = await playwrightRequest.newContext();
  try {
    const response = await context.get(
      `${GCS}/storage/v1/b/${bucket}/o/${encodeURIComponent(name)}`,
    );
    return response.ok();
  } finally {
    await context.dispose();
  }
}

export async function seedPurgeData(
  browser: Browser,
  tenant: ProvisionedTenant,
): Promise<SeededPurgeData> {
  const managerPage = await newActorPage(browser);
  await signInManager(managerPage, tenant);
  const serviceId = await seedService(managerPage);
  const customerPage = await newActorPage(browser);
  const customerEmail = uniqueTestEmail('purge-customer');
  const booking = await seedBooking(customerPage, managerPage, tenant, {
    serviceId,
    customerEmail,
    daysAhead: 3,
    then: 'approve',
  });
  await completeBooking(managerPage, booking.bookingId);
  const staffEmail = await seedStaffOfTenant(managerPage, tenant);
  await publishHotsiteWithEveryModule(managerPage);
  for (const object of storageObjectsOf(tenant.tenantId))
    await putObject(object.bucket, object.name);
  return {
    managerPage,
    bookingId: booking.bookingId,
    customerEmail,
    staffEmail,
    objectNames: storageObjectsOf(tenant.tenantId).map((object) => object.name),
  };
}

// A real foreign key that no cascade clears: the PostgreSQL error the BOOKING eraser hits when it
// deletes the booking is `23503`, which the purge classifies as permanent, so the job fails at once.
// The blocker is a table of the booking schema so it is dropped with nothing else touched.
export async function addPurgeBlocker(tenantId: string, bookingId: string): Promise<void> {
  await withClient(async (client) => {
    await client.query(
      `CREATE TABLE IF NOT EXISTS booking.e2e_purge_blocker (
         tenant_id uuid NOT NULL,
         booking_id uuid NOT NULL,
         FOREIGN KEY (tenant_id, booking_id) REFERENCES booking.bookings (tenant_id, id)
       )`,
    );
    await client.query(
      `INSERT INTO booking.e2e_purge_blocker (tenant_id, booking_id) VALUES ($1, $2)`,
      [tenantId, bookingId],
    );
  });
}

export async function removePurgeBlocker(): Promise<void> {
  await withClient((client) => client.query(`DROP TABLE IF EXISTS booking.e2e_purge_blocker`));
}
