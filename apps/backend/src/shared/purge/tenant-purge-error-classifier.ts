import {
  TenantPurgeInvalidBatchResultError,
  TenantPurgeInvalidWorkValueError,
} from './tenant-purge-work.errors';
import type { PurgeFailureCode } from './tenant-purge-work.types';

export type PurgeErrorClass =
  { kind: 'TRANSIENT' } | { kind: 'PERMANENT'; code: PurgeFailureCode; constraint?: string };

const MAX_CAUSE_DEPTH = 6;
const SQLSTATE = /^[0-9A-Z]{5}$/;
// A constraint name is a schema identifier. Anything else (a driver quirk) is dropped, never recorded.
const IDENTIFIER = /^[A-Za-z0-9_]{1,63}$/;

const CLASS_23_CODES: Readonly<Record<string, PurgeFailureCode>> = {
  '23503': 'FK_VIOLATION',
  '23001': 'FK_VIOLATION',
  '23514': 'CHECK_VIOLATION',
  '23505': 'UNIQUE_VIOLATION',
  '23P01': 'UNIQUE_VIOLATION',
  '23502': 'NOT_NULL_VIOLATION',
};

function codeOf(sqlState: string): PurgeFailureCode | null {
  if (sqlState.startsWith('23')) return CLASS_23_CODES[sqlState] ?? 'DATA_ERROR';
  if (sqlState.startsWith('22')) return 'DATA_ERROR';
  if (sqlState.startsWith('42')) return 'SCHEMA_ERROR';
  return null;
}

function readString(source: object, key: string): string | undefined {
  const value: unknown = Reflect.get(source, key);
  return typeof value === 'string' ? value : undefined;
}

function nextInChain(error: object): unknown {
  return Reflect.get(error, 'driverError') ?? Reflect.get(error, 'cause');
}

/**
 * Decides whether a participant's error can ever succeed on redelivery (M27-S15). `PERMANENT` is an
 * explicit list only: PostgreSQL classes 22 (data exception), 23 (integrity) and 42 (syntax or
 * undefined object), and the two kit shape errors (`INVARIANT`). Everything else is `TRANSIENT`:
 * contention, deadlock, serialization, lock-not-available, query timeout, connection loss, GCS and
 * provider errors, an unresolved outcome, an exhausted eraser and any unrecognised error. The chain
 * is followed through TypeORM's `driverError` and `cause`. The result carries a code and a schema
 * identifier only, never exception text.
 */
export function classifyPurgeError(error: unknown): PurgeErrorClass {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && typeof current === 'object' && current; depth++) {
    if (
      current instanceof TenantPurgeInvalidWorkValueError ||
      current instanceof TenantPurgeInvalidBatchResultError
    ) {
      return { kind: 'PERMANENT', code: 'INVARIANT' };
    }
    const sqlState = readString(current, 'code');
    const code = sqlState !== undefined && SQLSTATE.test(sqlState) ? codeOf(sqlState) : null;
    if (code) {
      const constraint = readString(current, 'constraint');
      return constraint !== undefined && IDENTIFIER.test(constraint)
        ? { kind: 'PERMANENT', code, constraint }
        : { kind: 'PERMANENT', code };
    }
    current = nextInChain(current);
  }
  return { kind: 'TRANSIENT' };
}
