import { Inject, Injectable } from '@nestjs/common';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { TenantPurgeEraserExhaustedError } from '../../../../shared/purge/tenant-purge-work.errors';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkSession,
} from '../../../../shared/purge/tenant-purge-work.types';
import { NOTIFICATION_PURGE_TABLES } from '../../domain/notification-purge-tables';
import {
  NOTIFICATION_TENANT_ERASER,
  INotificationTenantEraser,
} from '../ports/notification-tenant-eraser.port';

export interface PurgeNotificationTenantDataUseCaseInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
  reason: PurgeReason;
}

export type PurgeNotificationTenantDataUseCaseResult = ExecuteTenantPurgeWorkResult;

/** Full passes over the tables that may still find a row (one created between passes) before it fails. */
export const NOTIFICATION_VERIFY_MAX_PASSES = 3;

/**
 * The NOTIFICATION step of a tenant purge (UC-132 step 3, M27-S10): erases the tenant's rows of the
 * `notification` schema, then checks that every table is empty. It runs through the kit
 * (`TenantPurgeWorkService`: admission, durable replay, lease, time budget and the completion
 * event with the per-table counts), like the BOOKING, PLATFORM and STORAGE steps.
 *
 * Each table is erased by `session.eraseTable`, which opens one short transaction per batch; the
 * eraser adapter joins it. A redelivery or a continuation walks the list again from the first
 * table: a table already empty costs one empty batch. No domain event is published: notification logs and templates are
 * erased in bulk, never loaded as an aggregate, and nothing is sent.
 */
@Injectable()
export class PurgeNotificationTenantDataUseCase {
  static readonly CONSUMER_NAME = 'purge-tenant-notification';

  constructor(
    private readonly work: TenantPurgeWorkService,
    @Inject(NOTIFICATION_TENANT_ERASER) private readonly eraser: INotificationTenantEraser,
  ) {}

  execute(
    input: PurgeNotificationTenantDataUseCaseInput,
  ): Promise<PurgeNotificationTenantDataUseCaseResult> {
    return this.work.execute({
      tenantId: input.tenantId,
      jobId: input.purgeJobId,
      participant: 'NOTIFICATION',
      correlationId: input.correlationId,
      phase: { kind: 'REQUESTED', reason: input.reason },
      work: (session) => this.erase(input.tenantId, session),
    });
  }

  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (let pass = 0; pass < NOTIFICATION_VERIFY_MAX_PASSES; pass++) {
      await this.eraseEveryTable(tenantId, session);
      if (!(await this.anyRowLeft(tenantId))) return;
    }
    throw new TenantPurgeEraserExhaustedError(NOTIFICATION_VERIFY_MAX_PASSES);
  }

  private async eraseEveryTable(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (const table of NOTIFICATION_PURGE_TABLES) {
      await session.eraseTable(table, (limit) => this.eraser.deleteBatch(tenantId, table, limit));
    }
  }

  private async anyRowLeft(tenantId: string): Promise<boolean> {
    for (const table of NOTIFICATION_PURGE_TABLES) {
      if (await this.eraser.hasRows(tenantId, table)) return true;
    }
    return false;
  }
}
