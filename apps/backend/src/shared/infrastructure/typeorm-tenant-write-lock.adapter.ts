import { Injectable } from '@nestjs/common';
import type { TenantWriteLockPort } from '../ports/tenant-write-lock.port';
import { getActiveEntityManager } from './transaction-context';

// Brand-new key (M27-S03c), namespaced from day one: a key cannot change once it has protected
// real traffic, because a rolling deploy runs old and new code side by side.
const KEY_PREFIX = 'tenant-write:';

@Injectable()
export class TypeOrmTenantWriteLockAdapter implements TenantWriteLockPort {
  async lockShared(tenantId: string): Promise<void> {
    await this.acquire('pg_advisory_xact_lock_shared', tenantId);
  }

  async lockExclusive(tenantId: string): Promise<void> {
    await this.acquire('pg_advisory_xact_lock', tenantId);
  }

  private async acquire(
    fn: 'pg_advisory_xact_lock_shared' | 'pg_advisory_xact_lock',
    tenantId: string,
  ): Promise<void> {
    const manager = getActiveEntityManager();
    if (!manager) {
      throw new Error('Tenant write lock requires an active transaction');
    }
    // `fn` is one of the two literals above, never caller input.
    await manager.query(`SELECT ${fn}(hashtextextended($1::text, 0::bigint))`, [
      `${KEY_PREFIX}${tenantId}`,
    ]);
  }
}
