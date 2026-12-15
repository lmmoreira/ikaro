import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../domain/uuid-v7';
import {
  TenantAdmissionUnavailableError,
  TenantPurgingError,
} from '../domain/tenant-admission.errors';
import { TENANT_ACCESS_PORT } from '../ports/tenant-access.port';
import {
  TENANT_ADMITTED_TRANSACTION,
  type ITenantAdmittedTransaction,
} from '../ports/tenant-admitted-transaction.port';
import {
  TENANT_WRITE_LOCK_PORT,
  type TenantWriteLockPort,
} from '../ports/tenant-write-lock.port';
import { TRANSACTION_MANAGER, type ITransactionManager } from '../ports/transaction-manager.port';
import { InMemoryTenantAccessPort } from '../../test/infrastructure/in-memory-tenant-access.port';
import { createBookingIntegrationApp } from '../../test/utils/booking-integration-app';
import {
  databaseNow,
  holdTransaction,
  waitForBlockedLock,
} from '../../test/utils/booking-lock-race-world';
import { TransactionContentionError } from './transaction-contention.error';

// docs/LOCK_CATALOG.md P-W1 (M27-S03c), against real Postgres with real second connections. The
// purge request of S13 does not exist yet, so its side is driven directly: a transaction holding
// the lock in exclusive mode, exactly what the request takes. Each scenario uses a tenant of its
// own. Mutation checks: drop `lockShared` from `TenantAdmittedTransaction.run` and the first two
// tests never see a blocked session; make the writer take the exclusive mode and the "together"
// test waits for the 2 s lock timeout.
describe('the tenant write lock P-W1 (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let lock: TenantWriteLockPort;
  let admitted: ITenantAdmittedTransaction;
  let access: InMemoryTenantAccessPort;
  let env: { txManager: ITransactionManager };

  beforeAll(async () => {
    ({ app, ds } = await createBookingIntegrationApp());
    env = { txManager: app.get(TRANSACTION_MANAGER) };
    lock = app.get(TENANT_WRITE_LOCK_PORT);
    admitted = app.get(TENANT_ADMITTED_TRANSACTION);
    access = app.get(TENANT_ACCESS_PORT);
  });

  afterAll(async () => {
    await app.close();
  });

  it('writer_first_purge_waits_then_proceeds: the exclusive taker waits for a writer in flight', async () => {
    const tenantId = uuidv7();
    let releaseWriter!: () => void;
    const writerReleased = new Promise<void>((resolve) => (releaseWriter = resolve));
    let writerAdmitted!: () => void;
    const admittedSignal = new Promise<void>((resolve) => (writerAdmitted = resolve));
    const writer = admitted.run(tenantId, async () => {
      writerAdmitted();
      await writerReleased;
      return 'committed';
    });
    await admittedSignal;
    try {
      const since = await databaseNow(ds);
      let purgeFinished = false;
      const purge = env.txManager
        .run(() => lock.lockExclusive(tenantId))
        .then(() => {
          purgeFinished = true;
        });
      await Promise.race([
        waitForBlockedLock(ds, 'advisory', since),
        purge.then(() => {
          throw new Error('the purge request ran while a writer held the shared lock');
        }),
      ]);
      expect(purgeFinished).toBe(false);

      releaseWriter();
      await expect(writer).resolves.toBe('committed');
      await purge;
      expect(purgeFinished).toBe(true);
    } finally {
      releaseWriter();
    }
  });

  it('purge_first_writer_refused_after_fresh_read: a writer that arrives after the request waits, then sees the committed flag', async () => {
    const tenantId = uuidv7();
    const held = await holdTransaction({ txManager: env.txManager }, () =>
      lock.lockExclusive(tenantId),
    );
    try {
      const since = await databaseNow(ds);
      const work = jest.fn();
      const writer = admitted.run(tenantId, work).catch((error: unknown) => error);
      await Promise.race([
        waitForBlockedLock(ds, 'advisory', since),
        writer.then(() => {
          throw new Error('the writer ran without waiting for the purge request');
        }),
      ]);

      // The purge request commits its flag and lets go; only then may the writer read it.
      access.seedPurgeFlagOnly(tenantId);
      await held.release();

      expect(await writer).toBeInstanceOf(TenantPurgingError);
      expect(work).not.toHaveBeenCalled();
    } finally {
      await held.release();
    }
  });

  it('stale_second_instance_cached_operational_still_refused: the cached answer says operational', async () => {
    const tenantId = uuidv7();
    access.seed(tenantId, {
      status: 'ACTIVE',
      suspensionReason: null,
      operational: true,
      features: [],
    });
    access.seedPurgeFlagOnly(tenantId);

    await expect(admitted.run(tenantId, async () => 'written')).rejects.toBeInstanceOf(
      TenantPurgingError,
    );
  });

  it('failed_lookup_fails_closed: a purge read that errors admits nothing', async () => {
    const tenantId = uuidv7();
    access.isPurgeRequestedError = new Error('db down');
    try {
      await expect(admitted.run(tenantId, async () => 'written')).rejects.toBeInstanceOf(
        TenantAdmissionUnavailableError,
      );
    } finally {
      access.isPurgeRequestedError = null;
    }
  });

  it('two writers hold the shared lock together and never wait for each other', async () => {
    const tenantId = uuidv7();
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let first!: () => void;
    const firstAdmitted = new Promise<void>((resolve) => (first = resolve));
    const holder = admitted.run(tenantId, async () => {
      first();
      await released;
    });
    await firstAdmitted;
    try {
      // If the writer took the exclusive mode this would wait for the 2 s lock timeout and fail.
      await expect(admitted.run(tenantId, async () => 'second')).resolves.toBe('second');
    } finally {
      release();
      await holder;
    }
  });

  it("other_tenant_stays_writable: one tenant's purge request never blocks another tenant's writer", async () => {
    const [tenantA, tenantB] = [uuidv7(), uuidv7()];
    const held = await holdTransaction({ txManager: env.txManager }, () =>
      lock.lockExclusive(tenantA),
    );
    try {
      await expect(admitted.run(tenantB, async () => 'b')).resolves.toBe('b');
    } finally {
      await held.release();
    }
  });

  it('lock_timeout_is_retryable_503: a writer behind a stuck purge request fails after the lock timeout', async () => {
    const tenantId = uuidv7();
    const held = await holdTransaction({ txManager: env.txManager }, () =>
      lock.lockExclusive(tenantId),
    );
    try {
      await expect(admitted.run(tenantId, async () => 'written')).rejects.toBeInstanceOf(
        TransactionContentionError,
      );
    } finally {
      await held.release();
    }
  }, 10_000);

  it('rollback_releases_the_lock: a failing write leaves the tenant lockable at once', async () => {
    const tenantId = uuidv7();
    await expect(
      admitted.run(tenantId, async () => {
        throw new Error('write failed');
      }),
    ).rejects.toThrow('write failed');

    await expect(env.txManager.run(() => lock.lockExclusive(tenantId))).resolves.toBeUndefined();
  });

  it('the exclusive taker releases on commit, so the next writer is admitted', async () => {
    const tenantId = uuidv7();
    await env.txManager.run(() => lock.lockExclusive(tenantId));

    await expect(admitted.run(tenantId, async () => 'after')).resolves.toBe('after');
  });

  it('throws outside a transaction, like every other advisory lock', async () => {
    await expect(lock.lockShared(uuidv7())).rejects.toThrow(/active transaction/);
    await expect(lock.lockExclusive(uuidv7())).rejects.toThrow(/active transaction/);
  });
});
