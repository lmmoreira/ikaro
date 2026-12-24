import { Inject, Injectable } from '@nestjs/common';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { TenantPurgeEraserExhaustedError } from '../../../../shared/purge/tenant-purge-work.errors';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkSession,
} from '../../../../shared/purge/tenant-purge-work.types';
import { STAFF_PURGE_TABLES } from '../../domain/staff-purge-tables';
import { STAFF_TENANT_ERASER, IStaffTenantEraser } from '../ports/staff-tenant-eraser.port';

export interface PurgeStaffTenantDataUseCaseInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
  reason: PurgeReason;
}

export type PurgeStaffTenantDataUseCaseResult = ExecuteTenantPurgeWorkResult;

/** Full passes over the tables that may still find a row (one created between passes) before it fails. */
export const STAFF_VERIFY_MAX_PASSES = 3;

/**
 * The STAFF step of a tenant purge (UC-132 step 3, M27-S08): erases every row of the `staff`
 * schema for the tenant, then checks that every table is empty. It runs through the kit
 * (`TenantPurgeWorkService`: admission, durable replay, lease, time budget and the completion
 * event with the per-table counts), like the BOOKING, PLATFORM and STORAGE steps.
 *
 * Each table is erased by `session.eraseTable`, which opens one short transaction per batch; the
 * eraser adapter joins it. A redelivery or a continuation walks the list again from the first
 * table: a table already empty costs one empty batch. No domain event is published: staff are
 * erased in bulk, never loaded as an aggregate.
 */
@Injectable()
export class PurgeStaffTenantDataUseCase {
  static readonly CONSUMER_NAME = 'purge-tenant-staff';

  constructor(
    private readonly work: TenantPurgeWorkService,
    @Inject(STAFF_TENANT_ERASER) private readonly eraser: IStaffTenantEraser,
  ) {}

  execute(input: PurgeStaffTenantDataUseCaseInput): Promise<PurgeStaffTenantDataUseCaseResult> {
    return this.work.execute({
      tenantId: input.tenantId,
      jobId: input.purgeJobId,
      participant: 'STAFF',
      correlationId: input.correlationId,
      phase: { kind: 'REQUESTED', reason: input.reason },
      work: (session) => this.erase(input.tenantId, session),
    });
  }

  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (let pass = 0; pass < STAFF_VERIFY_MAX_PASSES; pass++) {
      await this.eraseEveryTable(tenantId, session);
      if (!(await this.anyRowLeft(tenantId))) return;
    }
    throw new TenantPurgeEraserExhaustedError(STAFF_VERIFY_MAX_PASSES);
  }

  private async eraseEveryTable(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (const table of STAFF_PURGE_TABLES) {
      await session.eraseTable(table, (limit) => this.eraser.deleteBatch(tenantId, table, limit));
    }
  }

  private async anyRowLeft(tenantId: string): Promise<boolean> {
    for (const table of STAFF_PURGE_TABLES) {
      if (await this.eraser.hasRows(tenantId, table)) return true;
    }
    return false;
  }
}
