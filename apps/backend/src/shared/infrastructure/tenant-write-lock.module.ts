import { Module } from '@nestjs/common';
import { TENANT_WRITE_LOCK_PORT } from '../ports/tenant-write-lock.port';
import { TypeOrmTenantWriteLockAdapter } from './typeorm-tenant-write-lock.adapter';

@Module({
  providers: [{ provide: TENANT_WRITE_LOCK_PORT, useClass: TypeOrmTenantWriteLockAdapter }],
  exports: [TENANT_WRITE_LOCK_PORT],
})
export class TenantWriteLockModule {}
