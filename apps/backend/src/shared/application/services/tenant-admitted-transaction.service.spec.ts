import { InMemoryTenantAccessPort } from '../../../test/infrastructure/in-memory-tenant-access.port';
import { InMemoryTenantWriteLock } from '../../../test/infrastructure/in-memory-tenant-write-lock';
import { InMemoryTransactionManager } from '../../../test/infrastructure/in-memory-transaction-manager';
import {
  TenantAdmissionUnavailableError,
  TenantPurgingError,
} from '../../domain/tenant-admission.errors';
import { TenantAdmittedTransaction } from './tenant-admitted-transaction.service';

const TENANT = '00000000-0000-7000-8000-00000000000a';

describe('TenantAdmittedTransaction', () => {
  let transactions: InMemoryTransactionManager;
  let lock: InMemoryTenantWriteLock;
  let access: InMemoryTenantAccessPort;
  let runner: TenantAdmittedTransaction;

  beforeEach(() => {
    transactions = new InMemoryTransactionManager();
    lock = new InMemoryTenantWriteLock();
    access = new InMemoryTenantAccessPort();
    runner = new TenantAdmittedTransaction(transactions, lock, access);
  });

  it('lock_taken_before_any_other_statement_of_the_work: shared lock, then the read, then the work', async () => {
    const order: string[] = [];
    jest.spyOn(lock, 'lockShared').mockImplementation(async () => {
      order.push('lock');
    });
    jest.spyOn(access, 'isPurgeRequested').mockImplementation(async () => {
      order.push('read');
      return false;
    });

    const result = await runner.run(TENANT, async () => {
      order.push('work');
      return 42;
    });

    expect(result).toBe(42);
    expect(order).toEqual(['lock', 'read', 'work']);
    expect(transactions.runCallCount).toBe(1);
  });

  it('confirmed_purge_throws_non_retryable_error and the work never runs', async () => {
    access.seedPurging(TENANT);
    const work = jest.fn();

    await expect(runner.run(TENANT, work)).rejects.toBeInstanceOf(TenantPurgingError);
    expect(work).not.toHaveBeenCalled();
  });

  it('failed_lookup_fails_closed_with_retryable_error and the work never runs', async () => {
    access.isPurgeRequestedError = new Error('db down');
    const work = jest.fn();

    const error = await runner.run(TENANT, work).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TenantAdmissionUnavailableError);
    expect((error as Error).cause).toEqual(new Error('db down'));
    expect(work).not.toHaveBeenCalled();
  });

  it('no_subscription_row_admits_provisioning: an unseeded tenant is not purging', async () => {
    await expect(runner.run(TENANT, async () => 'ok')).resolves.toBe('ok');
  });

  it('never trusts the cached access answer: only the authoritative read decides', async () => {
    access.seed(TENANT, {
      status: 'ACTIVE',
      suspensionReason: null,
      operational: true,
      features: [],
    });
    await runner.run(TENANT, async () => undefined);

    expect(access.getAccessCalls).toEqual([]);
    expect(access.isPurgeRequestedCalls).toEqual([TENANT]);
  });

  it('another tenant stays writable while one is purging', async () => {
    access.seedPurging(TENANT);

    await expect(
      runner.run('00000000-0000-7000-8000-00000000000b', async () => 'b'),
    ).resolves.toBe('b');
  });

  it('propagates the work error unchanged', async () => {
    await expect(
      runner.run(TENANT, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  });

  it('delegates scheduleAfterCommit to the transaction manager', async () => {
    const callback = jest.fn();
    await runner.run(TENANT, async () => {
      await runner.scheduleAfterCommit(callback);
    });

    expect(callback).toHaveBeenCalledTimes(1);
  });
});
