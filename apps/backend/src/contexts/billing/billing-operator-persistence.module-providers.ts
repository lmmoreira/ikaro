import { Provider, Type } from '@nestjs/common';
import { OPERATOR_AUDIT_REPOSITORY } from './application/ports/operator-audit-repository.port';
import { TENANT_PURGE_JOB_REPOSITORY } from './application/ports/tenant-purge-job-repository.port';
import { OperatorAuditEntity } from './infrastructure/entities/operator-audit.entity';
import { TenantPurgeJobEntity } from './infrastructure/entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from './infrastructure/entities/tenant-purge-step.entity';
import { TypeOrmOperatorAuditRepository } from './infrastructure/repositories/typeorm-operator-audit.repository';
import { TypeOrmTenantPurgeJobRepository } from './infrastructure/repositories/typeorm-tenant-purge-job.repository';

// The persistence the operator and purge paths write: the operator audit trail (M25-S15b, in the
// same transaction as the change it audits) and the tenant purge job with its steps (M27-S02).
// Split out of `billing.module.ts` to keep that file under the lint file-length cap, the way
// Booking keeps its providers in `booking.module-providers.ts`.
export const billingOperatorEntities: Type<unknown>[] = [
  OperatorAuditEntity,
  TenantPurgeJobEntity,
  TenantPurgeStepEntity,
];

export const billingOperatorProviders: Provider[] = [
  { provide: OPERATOR_AUDIT_REPOSITORY, useClass: TypeOrmOperatorAuditRepository },
  { provide: TENANT_PURGE_JOB_REPOSITORY, useClass: TypeOrmTenantPurgeJobRepository },
];
