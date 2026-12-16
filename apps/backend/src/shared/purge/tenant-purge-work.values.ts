import { TenantPurgeInvalidWorkValueError } from './tenant-purge-work.errors';
import type { TenantPurgeCounts, TenantPurgeMetadata } from './tenant-purge-work.types';

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  // Realm-safe: an object cloned or parsed in another realm has that realm's Object.prototype.
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

/** Counts are numbers only: per-table non-negative integers, never personal data. */
export function assertCounts(counts: unknown): asserts counts is TenantPurgeCounts {
  if (!isPlainObject(counts)) {
    throw new TenantPurgeInvalidWorkValueError('counts must be a plain object');
  }
  for (const [table, value] of Object.entries(counts)) {
    if (!Number.isInteger(value) || (value as number) < 0) {
      throw new TenantPurgeInvalidWorkValueError(`counts.${table} must be a non-negative integer`);
    }
  }
}

/**
 * The text PostgreSQL renders for a `jsonb` value (`"k": 1, "j": [1, 2]`): the table's size CHECKs
 * measure this, not the compact `JSON.stringify` form, so a value must be measured the same way.
 */
function toJsonbText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(toJsonbText).join(', ')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).map(
      ([k, v]) => `${JSON.stringify(k)}: ${toJsonbText(v)}`,
    );
    return `{${entries.join(', ')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Numbers are safe integers only. `jsonb` renders a number as a plain decimal while
 * `JSON.stringify` uses exponent form for the very small and very large, so a fractional or huge
 * number could not be measured the way the size CHECKs see it. A fraction travels as a string.
 */
function assertSafeIntegers(name: string, value: unknown): void {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new TenantPurgeInvalidWorkValueError(`${name} may hold integer numbers only`);
  }
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) assertSafeIntegers(name, child);
  }
}

/**
 * A plain JSON object whose stored form is no larger than `maxBytes`, returned as that stored form:
 * the JSON round trip drops what serialization drops (`undefined`, a `toJSON` that returns
 * nothing), so the caller keeps exactly what the database will hold, never a live reference.
 */
export function toBoundedStored<T extends object>(name: string, value: T, maxBytes: number): T {
  if (!isPlainObject(value)) {
    throw new TenantPurgeInvalidWorkValueError(`${name} must be a plain object`);
  }
  const text = JSON.stringify(value) as string | undefined;
  if (text === undefined) {
    throw new TenantPurgeInvalidWorkValueError(`${name} must be JSON-serializable`);
  }
  const stored = JSON.parse(text) as T;
  assertSafeIntegers(name, stored);
  if (Buffer.byteLength(toJsonbText(stored), 'utf8') > maxBytes) {
    throw new TenantPurgeInvalidWorkValueError(`${name} exceeds ${maxBytes} bytes`);
  }
  return stored;
}

export function assertBoundedObject(
  name: string,
  value: unknown,
  maxBytes: number,
): asserts value is TenantPurgeMetadata {
  toBoundedStored(name, value as object, maxBytes);
}

export function addCounts(
  base: TenantPurgeCounts,
  table: string,
  deleted: number,
): TenantPurgeCounts {
  const previous = Object.hasOwn(base, table) ? base[table] : 0;
  return { ...base, [table]: previous + deleted };
}
