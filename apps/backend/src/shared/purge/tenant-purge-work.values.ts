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

/** A plain JSON object no larger than `maxBytes` once serialized (the table's CHECK is the backstop). */
export function assertBoundedObject(
  name: string,
  value: unknown,
  maxBytes: number,
): asserts value is TenantPurgeMetadata {
  if (!isPlainObject(value)) {
    throw new TenantPurgeInvalidWorkValueError(`${name} must be a plain object`);
  }
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > maxBytes) {
    throw new TenantPurgeInvalidWorkValueError(`${name} exceeds ${maxBytes} bytes`);
  }
}

export function addCounts(
  base: TenantPurgeCounts,
  table: string,
  deleted: number,
): TenantPurgeCounts {
  return { ...base, [table]: (base[table] ?? 0) + deleted };
}
