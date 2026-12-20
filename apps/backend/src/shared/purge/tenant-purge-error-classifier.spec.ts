import { TransactionContentionError } from '../infrastructure/transaction-contention.error';
import { classifyPurgeError } from './tenant-purge-error-classifier';
import {
  TenantPurgeEraserExhaustedError,
  TenantPurgeInvalidBatchResultError,
  TenantPurgeInvalidWorkValueError,
  TenantPurgeUnresolvedOutcomesError,
} from './tenant-purge-work.errors';

const sqlError = (code: string, constraint?: string): Error =>
  Object.assign(new Error(`driver ${code}`), { code, ...(constraint ? { constraint } : {}) });

describe('classifyPurgeError', () => {
  it.each([
    ['23503', 'FK_VIOLATION'],
    ['23001', 'FK_VIOLATION'],
    ['23514', 'CHECK_VIOLATION'],
    ['23505', 'UNIQUE_VIOLATION'],
    ['23P01', 'UNIQUE_VIOLATION'],
    ['23502', 'NOT_NULL_VIOLATION'],
    ['23000', 'DATA_ERROR'],
    ['22001', 'DATA_ERROR'],
    ['22P02', 'DATA_ERROR'],
    ['42P01', 'SCHEMA_ERROR'],
    ['42703', 'SCHEMA_ERROR'],
  ])('sqlstate %s is permanent %s with the driver constraint', (sqlState, code) => {
    expect(classifyPurgeError(sqlError(sqlState, 'CHK_some_constraint'))).toEqual({
      kind: 'PERMANENT',
      code,
      constraint: 'CHK_some_constraint',
    });
  });

  it('omits the constraint when the driver carries none', () => {
    expect(classifyPurgeError(sqlError('23503'))).toEqual({
      kind: 'PERMANENT',
      code: 'FK_VIOLATION',
    });
  });

  it('drops a constraint that is not a schema identifier (no free text reaches the job)', () => {
    const result = classifyPurgeError(sqlError('23503', 'joao@example.com is missing'));
    expect(result).toEqual({ kind: 'PERMANENT', code: 'FK_VIOLATION' });
  });

  it('finds the driver error through TypeORM driverError and through cause', () => {
    const viaDriver = Object.assign(new Error('query failed'), {
      driverError: sqlError('23505', 'UQ_x'),
    });
    const viaCause = new Error('wrapped', { cause: viaDriver });
    expect(classifyPurgeError(viaCause)).toEqual({
      kind: 'PERMANENT',
      code: 'UNIQUE_VIOLATION',
      constraint: 'UQ_x',
    });
  });

  it.each([
    ['invalid work value', new TenantPurgeInvalidWorkValueError('too large')],
    ['invalid batch result', new TenantPurgeInvalidBatchResultError(-1)],
  ])('%s is a permanent INVARIANT', (_name, error) => {
    expect(classifyPurgeError(error)).toEqual({ kind: 'PERMANENT', code: 'INVARIANT' });
  });

  it.each([
    ['contention', new TransactionContentionError('55P03', sqlError('55P03'))],
    ['deadlock', sqlError('40P01')],
    ['serialization', sqlError('40001')],
    ['lock not available', sqlError('55P03')],
    ['query timeout', sqlError('57014')],
    ['connection loss', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })],
    ['connection exception', sqlError('08006')],
    ['gcs error', Object.assign(new Error('gcs 503'), { code: 503 })],
    ['unresolved outcomes', new TenantPurgeUnresolvedOutcomesError(['op'])],
    ['eraser exhausted', new TenantPurgeEraserExhaustedError(5)],
    ['unrecognised error', new Error('boom')],
    ['a thrown string', 'boom'],
    ['null', null],
  ])('%s is transient', (_name, error) => {
    expect(classifyPurgeError(error)).toEqual({ kind: 'TRANSIENT' });
  });

  it('terminates on a cyclic cause chain', () => {
    const a: Error & { cause?: unknown } = new Error('a');
    const b = new Error('b', { cause: a });
    a.cause = b;
    expect(classifyPurgeError(a)).toEqual({ kind: 'TRANSIENT' });
  });

  it('never puts exception text in the result (an e-mail in the message leaves no trace)', () => {
    const error = Object.assign(new Error('Key (email)=(maria@example.com) is not present'), {
      code: '23503',
      constraint: 'FK_customer',
    });
    expect(JSON.stringify(classifyPurgeError(error))).not.toContain('maria@example.com');
  });
});
