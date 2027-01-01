// @tier standard
// @area platform, billing

import { expect, test } from '@playwright/test';
import {
  erasedTablesHoldingRows,
  formatTenantDate,
  missingKeptRows,
  objectExistsFromStatus,
  PRIVATE_BUCKET,
  PUBLIC_BUCKET,
  atLeastDaysAfter,
  storageObjectsOf,
  unseededAndUnlisted,
} from './purge-checks';

// Unit specs of the decisions behind the tenant-purge assertions (M27-S24): they run without the
// E2E stack, so a wrong rule here fails in seconds instead of inside a three-minute scenario.

const TENANT = '0192f5a0-0000-7000-8000-000000000001';
const OTHER = '0192f5a0-0000-7000-8000-000000000002';

test.describe('storageObjectsOf', () => {
  test('puts each object under its tenant and in the bucket its path lives in', () => {
    const objects = storageObjectsOf(TENANT);

    expect(objects).toEqual([
      { bucket: PRIVATE_BUCKET, name: `tenants/${TENANT}/e2e-purge/private.txt` },
      { bucket: PUBLIC_BUCKET, name: `tenants/${TENANT}/e2e-purge/public.txt` },
      { bucket: PRIVATE_BUCKET, name: `tmp/${TENANT}/e2e-purge/staged.txt` },
    ]);
  });

  test('never names an object of another tenant', () => {
    const names = storageObjectsOf(TENANT).map((object) => object.name);

    expect(names.some((name) => name.includes(OTHER))).toBe(false);
  });
});

test.describe('objectExistsFromStatus', () => {
  test('a found object exists and a 404 is the only absence', () => {
    expect(objectExistsFromStatus(200)).toBe(true);
    expect(objectExistsFromStatus(404)).toBe(false);
  });

  test('a refused or unavailable lookup is an error, never proof of erasure', () => {
    expect(() => objectExistsFromStatus(403)).toThrow(/403/);
    expect(() => objectExistsFromStatus(503)).toThrow(/503/);
  });
});

test.describe('erasedTablesHoldingRows', () => {
  test('ignores the kept schemas and reports every other table that still has rows', () => {
    const counts = {
      'billing.charges': 3,
      'shared.outbox': 7,
      'booking.bookings': 0,
      'customer.customers': 2,
      'staff.staff': 1,
    };

    expect(erasedTablesHoldingRows(counts)).toEqual(['customer.customers', 'staff.staff']);
  });

  test('is empty when every erased table is empty', () => {
    expect(erasedTablesHoldingRows({ 'billing.charges': 3, 'booking.bookings': 0 })).toEqual([]);
  });
});

test.describe('unseededAndUnlisted', () => {
  const counts = {
    'booking.services': 1,
    'booking.bookings': 0,
    'chatbot.sessions': 0,
    'billing.charges': 0,
    'shared.outbox': 0,
  };

  test('names an erased table with no row that is not listed, and ignores the kept schemas', () => {
    expect(unseededAndUnlisted(counts, {})).toEqual(['booking.bookings', 'chatbot.sessions']);
  });

  test('a listed table is accepted whatever its count', () => {
    expect(
      unseededAndUnlisted(counts, {
        'booking.bookings': 'reason',
        'chatbot.sessions': 'reason',
      }),
    ).toEqual([]);
  });

  test('a table that has rows needs no entry', () => {
    expect(unseededAndUnlisted({ 'booking.services': 2 }, {})).toEqual([]);
  });
});

test.describe('missingKeptRows', () => {
  const before = { charges: ['c1', 'c2'], chargeLines: ['l1'] };

  test('reports nothing when every kept row is still there, and accepts new ones', () => {
    expect(missingKeptRows(before, { charges: ['c1', 'c2', 'c3'], chargeLines: ['l1'] })).toEqual(
      [],
    );
  });

  test('names a deleted charge and a deleted charge line', () => {
    expect(missingKeptRows(before, { charges: ['c2'], chargeLines: [] })).toEqual([
      'charge c1',
      'charge line l1',
    ]);
  });

  test('an empty expected set is valid (a trial with no charges)', () => {
    expect(
      missingKeptRows({ charges: [], chargeLines: [] }, { charges: [], chargeLines: [] }),
    ).toEqual([]);
  });
});

test.describe('formatTenantDate', () => {
  // 02:30 UTC on the 12th is still the 11th in São Paulo (UTC-3).
  const instant = '2026-03-12T02:30:00.000Z';

  test('writes the calendar day in the tenant zone in each of the three formats', () => {
    expect(formatTenantDate(instant, 'America/Sao_Paulo', 'DD/MM/YYYY')).toBe('11/03/2026');
    expect(formatTenantDate(instant, 'America/Sao_Paulo', 'MM/DD/YYYY')).toBe('03/11/2026');
    expect(formatTenantDate(instant, 'America/Sao_Paulo', 'YYYY-MM-DD')).toBe('2026-03-11');
  });

  test('a zone ahead of UTC reads the next day', () => {
    expect(formatTenantDate('2026-03-11T23:30:00.000Z', 'Asia/Tokyo', 'YYYY-MM-DD')).toBe(
      '2026-03-12',
    );
  });
});

test.describe('atLeastDaysAfter', () => {
  const mark = '2026-03-01T12:00:00.000Z';

  test('is true from exactly the lead time on', () => {
    expect(atLeastDaysAfter(mark, '2026-03-08T12:00:00.000Z', 7)).toBe(true);
    expect(atLeastDaysAfter(mark, '2026-03-09T00:00:00.000Z', 7)).toBe(true);
  });

  test('is false a moment before the lead time', () => {
    expect(atLeastDaysAfter(mark, '2026-03-08T11:59:59.999Z', 7)).toBe(false);
  });
});
