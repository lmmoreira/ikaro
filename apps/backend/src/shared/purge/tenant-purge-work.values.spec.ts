import { PURGE_CHECKPOINT_MAX_BYTES } from './tenant-purge-kit.constants';
import { TenantPurgeInvalidWorkValueError } from './tenant-purge-work.errors';
import {
  addCounts,
  assertCounts,
  isPlainObject,
  toBoundedStored,
} from './tenant-purge-work.values';

describe('tenant purge work values', () => {
  describe('toBoundedStored', () => {
    // PostgreSQL renders `{"k": "..."}` with a space after the colon, so a value of N compact
    // bytes is stored as N + 1: the limit is measured on that form.
    const keyed = (length: number) => ({ k: 'x'.repeat(length) });
    const overhead = Buffer.byteLength('{"k": ""}', 'utf8');

    it('accepts a value whose stored form is exactly at the limit', () => {
      const value = keyed(PURGE_CHECKPOINT_MAX_BYTES - overhead);
      expect(toBoundedStored('checkpoint', value, PURGE_CHECKPOINT_MAX_BYTES)).toEqual(value);
    });

    it('rejects a value one byte past the limit once stored, though its compact form fits', () => {
      const value = keyed(PURGE_CHECKPOINT_MAX_BYTES - overhead + 1);
      expect(Buffer.byteLength(JSON.stringify(value), 'utf8')).toBeLessThanOrEqual(
        PURGE_CHECKPOINT_MAX_BYTES,
      );
      expect(() => toBoundedStored('checkpoint', value, PURGE_CHECKPOINT_MAX_BYTES)).toThrow(
        TenantPurgeInvalidWorkValueError,
      );
    });

    it('measures array separators and nested objects the way jsonb renders them', () => {
      // `{"a": [1, 2], "b": {"c": 3}}` is 28 bytes stored, 24 compact.
      const value = { a: [1, 2], b: { c: 3 } };
      expect(toBoundedStored('v', value, 28)).toEqual(value);
      expect(() => toBoundedStored('v', value, 27)).toThrow(/exceeds 27 bytes/);
    });

    it('measures a number in exponent form as the decimal jsonb stores', () => {
      // `{"n": 0.0000001}` is 16 bytes stored; JSON.stringify writes `1e-7`, which is 9 compact.
      expect(toBoundedStored('v', { n: 1e-7 }, 16)).toEqual({ n: 1e-7 });
      expect(() => toBoundedStored('v', { n: 1e-7 }, 15)).toThrow(/exceeds 15 bytes/);
      // `{"n": 1000000000000000000000}` is 29 bytes stored.
      expect(toBoundedStored('v', { n: 1e21 }, 29)).toEqual({ n: 1e21 });
      expect(() => toBoundedStored('v', { n: 1e21 }, 28)).toThrow(/exceeds 28 bytes/);
    });

    it('returns an independent copy, so a later change to the caller object is not stored', () => {
      const value = { cursor: { id: 'A' } };
      const stored = toBoundedStored('checkpoint', value, PURGE_CHECKPOINT_MAX_BYTES);
      value.cursor.id = 'B';
      expect(stored).toEqual({ cursor: { id: 'A' } });
    });

    it('rejects a value that serializes to nothing', () => {
      const vanishing = {
        toJSON() {
          return undefined;
        },
      };
      expect(() => toBoundedStored('detail', vanishing, 100)).toThrow(/JSON-serializable/);
    });

    it('rejects a non-object', () => {
      expect(() => toBoundedStored('v', [1] as unknown as object, 100)).toThrow(/plain object/);
      expect(() => toBoundedStored('v', null as unknown as object, 100)).toThrow(/plain object/);
    });
  });

  describe('addCounts', () => {
    it('accumulates per table', () => {
      expect(addCounts({ a: 2 }, 'a', 3)).toEqual({ a: 5 });
      expect(addCounts({ a: 2 }, 'b', 1)).toEqual({ a: 2, b: 1 });
    });

    it('reads only an own count, never an inherited member such as "constructor"', () => {
      expect(addCounts({}, 'constructor', 1)).toEqual({ constructor: 1 });
    });
  });

  describe('assertCounts and isPlainObject', () => {
    it('rejects a negative or fractional count', () => {
      expect(() => assertCounts({ a: -1 })).toThrow(/non-negative integer/);
      expect(() => assertCounts({ a: 1.5 })).toThrow(/non-negative integer/);
      expect(() => assertCounts({ a: 0 })).not.toThrow();
    });

    it('recognises plain, null-prototype and cloned objects but not class instances', () => {
      expect(isPlainObject({})).toBe(true);
      expect(isPlainObject(Object.create(null))).toBe(true);
      expect(isPlainObject(structuredClone({ a: 1 }))).toBe(true);
      expect(isPlainObject(new Date())).toBe(false);
      expect(isPlainObject(null)).toBe(false);
    });
  });
});
