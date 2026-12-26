import { Provider, Type } from '@nestjs/common';
import { TENANT_PURGE_DISPATCH_VALIDATOR } from '../../shared/ports/tenant-purge-dispatch-validator.port';
import { TENANT_PURGE_FAILURE_RECORDER } from '../../shared/ports/tenant-purge-failure-recorder.port';
import { OPERATOR_AUDIT_REPOSITORY } from './application/ports/operator-audit-repository.port';
import { TENANT_PURGE_JOB_REPOSITORY } from './application/ports/tenant-purge-job-repository.port';
import { ListOperatorAccountsUseCase } from './application/use-cases/list-operator-accounts.use-case';
import { RecordTenantPurgeFailureUseCase } from './application/use-cases/record-tenant-purge-failure.use-case';
import { RecordTenantPurgeStepUseCase } from './application/use-cases/record-tenant-purge-step.use-case';
import { OperatorDeleteTenantUseCase } from './application/use-cases/operator-delete-tenant.use-case';
import { RetryTenantPurgeUseCase } from './application/use-cases/retry-tenant-purge.use-case';
import { TenantPurgeRequesterService } from './application/services/tenant-purge-requester.service';
import { BillingAuditLogHandler } from './infrastructure/events/billing-audit-log.handler';
import { TenantPurgeContextCompletedHandler } from './infrastructure/events/tenant-purge-context-completed.handler';
import { OperatorAuditEntity } from './infrastructure/entities/operator-audit.entity';
import { TenantPurgeJobEntity } from './infrastructure/entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from './infrastructure/entities/tenant-purge-step.entity';
import { BillingTenantPurgeDispatchValidator } from './infrastructure/purge/billing-tenant-purge-dispatch-validator';
import { BillingTenantPurgeFailureRecorder } from './infrastructure/purge/billing-tenant-purge-failure-recorder';
import { TypeOrmOperatorAuditRepository } from './infrastructure/repositories/typeorm-operator-audit.repository';
import { TypeOrmTenantPurgeJobRepository } from './infrastructure/repositories/typeorm-tenant-purge-job.repository';

// The persistence the operator and purge paths write: the operator audit trail (M25-S15b, in the
// same transaction as the change it audits) and the tenant purge job with its steps (M27-S02).
// Split out of `billing.module.ts` to keep that file under the lint file-length cap, the way
// Booking keeps its providers in `booking.module-providers.ts`.
const entities: Type<unknown>[] = [
  OperatorAuditEntity,
  TenantPurgeJobEntity,
  TenantPurgeStepEntity,
];

const providers: Provider[] = [
  { provide: OPERATOR_AUDIT_REPOSITORY, useClass: TypeOrmOperatorAuditRepository },
  { provide: TENANT_PURGE_JOB_REPOSITORY, useClass: TypeOrmTenantPurgeJobRepository },
  // Admission of every purge participant's delivery (M27-S04); the kit itself lives in shared/.
  { provide: TENANT_PURGE_DISPATCH_VALIDATOR, useClass: BillingTenantPurgeDispatchValidator },
  // The purge coordinator (M27-S13): step recording; the operator delete (M27-S17) requests a purge.
  OperatorDeleteTenantUseCase,
  RecordTenantPurgeStepUseCase,
  // Failure recording and the operator retry (M27-S15); the handler base reaches the recorder
  // through its token, the two operator controllers call the retry.
  { provide: TENANT_PURGE_FAILURE_RECORDER, useClass: BillingTenantPurgeFailureRecorder },
  RecordTenantPurgeFailureUseCase,
  RetryTenantPurgeUseCase,
  // The owner's list reads the latest job and its work rows (M27-S18): provided here, beside the
  // two repositories it reads, and exported for the owner controller's own module.
  ListOperatorAccountsUseCase,
  TenantPurgeContextCompletedHandler,
  BillingAuditLogHandler,
  TenantPurgeRequesterService,
];

// What `BillingModule` exports of this persistence to the rest of the app (the purge kit reads the
// dispatch validator through its token, M27-S04; every participant handler reads the failure
// recorder through its token, M27-S15). `RetryTenantPurgeUseCase`, `OperatorDeleteTenantUseCase`
// and `ListOperatorAccountsUseCase` are exported for the owner operator controller, which lives in its own module
// (`BillingOwnerOperatorModule`).
const moduleExports: (symbol | Type<unknown>)[] = [
  TENANT_PURGE_DISPATCH_VALIDATOR,
  TENANT_PURGE_FAILURE_RECORDER,
  RetryTenantPurgeUseCase,
  OperatorDeleteTenantUseCase,
  ListOperatorAccountsUseCase,
];

export const billingOperatorPersistence = { entities, providers, exports: moduleExports };
