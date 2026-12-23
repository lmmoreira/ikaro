import { Inject, Injectable } from '@nestjs/common';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { TenantPurgeEraserExhaustedError } from '../../../../shared/purge/tenant-purge-work.errors';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkSession,
} from '../../../../shared/purge/tenant-purge-work.types';
import { CUSTOMER_PURGE_TABLES } from '../../domain/customer-purge-tables';
import {
  CUSTOMER_TENANT_ERASER,
  ICustomerTenantEraser,
} from '../ports/customer-tenant-eraser.port';

export interface PurgeCustomerTenantDataUseCaseInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
  reason: PurgeReason;
}

export type PurgeCustomerTenantDataUseCaseResult = ExecuteTenantPurgeWorkResult;

/** Full passes over the tables that may still find a row (one created between passes) before it fails. */
export const CUSTOMER_VERIFY_MAX_PASSES = 3;

/**
 * The CUSTOMER step of a tenant purge (UC-132 step 3, M27-S07): erases every row of the `customer`
 * schema for the tenant, then checks that every table is empty. It runs through the kit
 * (`TenantPurgeWorkService`: admission, durable replay, lease, time budget and the completion
 * event with the per-table counts), like the BOOKING, PLATFORM and STORAGE steps.
 *
 * Each table is erased by `session.eraseTable`, which opens one short transaction per batch; the
 * eraser adapter joins it. A redelivery or a continuation walks the list again from the first
 * table: a table already empty costs one empty batch. No domain event is published: customers are
 * erased in bulk, never loaded as an aggregate.
 */
@Injectable()
export class PurgeCustomerTenantDataUseCase {
  static readonly CONSUMER_NAME = 'purge-tenant-customer';

  constructor(
    private readonly work: TenantPurgeWorkService,
    @Inject(CUSTOMER_TENANT_ERASER) private readonly eraser: ICustomerTenantEraser,
  ) {}

  execute(
    input: PurgeCustomerTenantDataUseCaseInput,
  ): Promise<PurgeCustomerTenantDataUseCaseResult> {
    return this.work.execute({
      tenantId: input.tenantId,
      jobId: input.purgeJobId,
      participant: 'CUSTOMER',
      correlationId: input.correlationId,
      phase: { kind: 'REQUESTED', reason: input.reason },
      work: (session) => this.erase(input.tenantId, session),
    });
  }

  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (let pass = 0; pass < CUSTOMER_VERIFY_MAX_PASSES; pass++) {
      await this.eraseEveryTable(tenantId, session);
      if (!(await this.anyRowLeft(tenantId))) return;
    }
    throw new TenantPurgeEraserExhaustedError(CUSTOMER_VERIFY_MAX_PASSES);
  }

  private async eraseEveryTable(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (const table of CUSTOMER_PURGE_TABLES) {
      await session.eraseTable(table, (limit) => this.eraser.deleteBatch(tenantId, table, limit));
    }
  }

  private async anyRowLeft(tenantId: string): Promise<boolean> {
    for (const table of CUSTOMER_PURGE_TABLES) {
      if (await this.eraser.hasRows(tenantId, table)) return true;
    }
    return false;
  }
}
