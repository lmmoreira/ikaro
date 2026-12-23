import { Inject, Injectable } from '@nestjs/common';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { TenantPurgeEraserExhaustedError } from '../../../../shared/purge/tenant-purge-work.errors';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkSession,
} from '../../../../shared/purge/tenant-purge-work.types';
import { BOOKING_PURGE_TABLES } from '../../domain/booking-purge-tables';
import { BOOKING_TENANT_ERASER, IBookingTenantEraser } from '../ports/booking-tenant-eraser.port';

export interface PurgeBookingTenantDataUseCaseInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
  reason: PurgeReason;
}

export type PurgeBookingTenantDataUseCaseResult = ExecuteTenantPurgeWorkResult;

/** Full passes over the 23 tables that may still find a row (one created between passes) before it fails. */
export const BOOKING_VERIFY_MAX_PASSES = 3;

/**
 * The BOOKING step of a tenant purge (UC-132 step 3, M27-S06): erases every row of the `booking`
 * schema for the tenant, children first, then checks that every table is empty. It runs through
 * the kit (`TenantPurgeWorkService`: admission, durable replay, lease, time budget and the
 * completion event with the per-table counts), like the PLATFORM and STORAGE steps.
 *
 * Each table is erased by `session.eraseTable`, which opens one short transaction per batch; the
 * eraser adapter joins it. A redelivery or a continuation walks the list again from the first
 * table: the tables already empty cost one empty batch each.
 */
@Injectable()
export class PurgeBookingTenantDataUseCase {
  static readonly CONSUMER_NAME = 'purge-tenant-booking';

  constructor(
    private readonly work: TenantPurgeWorkService,
    @Inject(BOOKING_TENANT_ERASER) private readonly eraser: IBookingTenantEraser,
  ) {}

  execute(input: PurgeBookingTenantDataUseCaseInput): Promise<PurgeBookingTenantDataUseCaseResult> {
    return this.work.execute({
      tenantId: input.tenantId,
      jobId: input.purgeJobId,
      participant: 'BOOKING',
      correlationId: input.correlationId,
      phase: { kind: 'REQUESTED', reason: input.reason },
      work: (session) => this.erase(input.tenantId, session),
    });
  }

  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (let pass = 0; pass < BOOKING_VERIFY_MAX_PASSES; pass++) {
      await this.eraseEveryTable(tenantId, session);
      if (!(await this.anyRowLeft(tenantId))) return;
    }
    throw new TenantPurgeEraserExhaustedError(BOOKING_VERIFY_MAX_PASSES);
  }

  private async eraseEveryTable(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (const table of BOOKING_PURGE_TABLES) {
      await session.eraseTable(table, (limit) => this.eraser.deleteBatch(tenantId, table, limit));
    }
  }

  private async anyRowLeft(tenantId: string): Promise<boolean> {
    for (const table of BOOKING_PURGE_TABLES) {
      if (await this.eraser.hasRows(tenantId, table)) return true;
    }
    return false;
  }
}
