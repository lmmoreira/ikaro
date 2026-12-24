import { Inject, Injectable } from '@nestjs/common';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { classifyPurgeError } from '../../../../shared/purge/tenant-purge-error-classifier';
import { TenantPurgeEraserExhaustedError } from '../../../../shared/purge/tenant-purge-work.errors';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkSession,
} from '../../../../shared/purge/tenant-purge-work.types';
import { LOYALTY_PURGE_TABLES } from '../../domain/loyalty-purge-tables';
import { LOYALTY_TENANT_ERASER, ILoyaltyTenantEraser } from '../ports/loyalty-tenant-eraser.port';

export interface PurgeLoyaltyTenantDataUseCaseInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
  reason: PurgeReason;
}

export type PurgeLoyaltyTenantDataUseCaseResult = ExecuteTenantPurgeWorkResult;

/**
 * Full passes over the tables that may still find a row (one created between passes), or meet a
 * late expiry-log row, before the step fails.
 */
export const LOYALTY_VERIFY_MAX_PASSES = 3;

/**
 * The one constraint a late write can trip: `balance_expiry_log.entry_id` references
 * `loyalty_entries(id)` with no `ON DELETE`. Any other integrity error is a defect and stays
 * permanent.
 */
const EXPIRY_LOG_ENTRY_FK = 'FK_balance_expiry_log_entry';

/**
 * The LOYALTY step of a tenant purge (UC-132 step 3, M27-S09): erases the expiry log (through its
 * entry), the redemptions, the entries and the balances of the tenant, then checks that every
 * table is empty. It runs through the kit (`TenantPurgeWorkService`: admission, durable replay,
 * lease, time budget and the completion event with the per-table counts), like the BOOKING,
 * CUSTOMER and STAFF steps.
 *
 * `ExpirePointsJob` may have started just before the purge was requested and write a log row for
 * an entry after the log was emptied; deleting that entry then fails on the foreign key. That one
 * conflict starts another pass from the log (the failed batch rolled back, so nothing is lost);
 * after `LOYALTY_VERIFY_MAX_PASSES` it ends as the kit's transient exhausted error. No domain
 * event is published: rows are erased in bulk, never loaded as aggregates, so no `PointsExpired`
 * or `LoyaltyRedeemed` is raised.
 */
@Injectable()
export class PurgeLoyaltyTenantDataUseCase {
  static readonly CONSUMER_NAME = 'purge-tenant-loyalty';

  constructor(
    private readonly work: TenantPurgeWorkService,
    @Inject(LOYALTY_TENANT_ERASER) private readonly eraser: ILoyaltyTenantEraser,
  ) {}

  execute(input: PurgeLoyaltyTenantDataUseCaseInput): Promise<PurgeLoyaltyTenantDataUseCaseResult> {
    return this.work.execute({
      tenantId: input.tenantId,
      jobId: input.purgeJobId,
      participant: 'LOYALTY',
      correlationId: input.correlationId,
      phase: { kind: 'REQUESTED', reason: input.reason },
      work: (session) => this.erase(input.tenantId, session),
    });
  }

  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (let pass = 0; pass < LOYALTY_VERIFY_MAX_PASSES; pass++) {
      const walked = await this.eraseEveryTable(tenantId, session);
      if (walked && !(await this.anyRowLeft(tenantId))) return;
    }
    throw new TenantPurgeEraserExhaustedError(LOYALTY_VERIFY_MAX_PASSES);
  }

  /** False when a late expiry-log row blocked the entries delete: the caller walks the list again. */
  private async eraseEveryTable(
    tenantId: string,
    session: TenantPurgeWorkSession,
  ): Promise<boolean> {
    for (const table of LOYALTY_PURGE_TABLES) {
      try {
        await session.eraseTable(table, (limit) => this.eraser.deleteBatch(tenantId, table, limit));
      } catch (error) {
        if (table === 'loyalty_entries' && isLateExpiryLogConflict(error)) return false;
        throw error;
      }
    }
    return true;
  }

  private async anyRowLeft(tenantId: string): Promise<boolean> {
    for (const table of LOYALTY_PURGE_TABLES) {
      if (await this.eraser.hasRows(tenantId, table)) return true;
    }
    return false;
  }
}

function isLateExpiryLogConflict(error: unknown): boolean {
  const classified = classifyPurgeError(error);
  return (
    classified.kind === 'PERMANENT' &&
    classified.code === 'FK_VIOLATION' &&
    classified.constraint === EXPIRY_LOG_ENTRY_FK
  );
}
