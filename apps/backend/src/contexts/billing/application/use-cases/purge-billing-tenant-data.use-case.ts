import { Inject, Injectable } from '@nestjs/common';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { TenantPurgeEraserExhaustedError } from '../../../../shared/purge/tenant-purge-work.errors';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkSession,
} from '../../../../shared/purge/tenant-purge-work.types';
import { BILLING_PURGE_TABLES } from '../../domain/billing-purge-tables';
import { BILLING_TENANT_ERASER, IBillingTenantEraser } from '../ports/billing-tenant-eraser.port';

export interface PurgeBillingTenantDataUseCaseInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
  reason: PurgeReason;
}

export type PurgeBillingTenantDataUseCaseResult = ExecuteTenantPurgeWorkResult;

/** Full passes over the targets that may still find a row (one written between passes) before it fails. */
export const BILLING_VERIFY_MAX_PASSES = 3;

/**
 * The BILLING step of a tenant purge (UC-132 step 3, M27-S12): deletes the signup registration,
 * anonymises the billing account and the operator audit payloads and scrubs the charge links, then
 * checks that nothing still needs it. It runs through the kit (`TenantPurgeWorkService`:
 * admission, durable replay, lease, time budget and the completion event with the per-table
 * counts), like the other participants. Every subscription, charge, charge line, provider event
 * and the purge job itself are kept (fiscal retention): the port has no method that could delete them.
 *
 * Each batch is one short transaction opened by `session.eraseTable`; the eraser's single
 * statement joins it, so the step takes no Billing lock of its own (docs/LOCK_CATALOG.md, P-K1).
 * A redelivery or a continuation walks the list again from the first target: a target with nothing
 * left costs one empty batch. No domain event is published.
 */
@Injectable()
export class PurgeBillingTenantDataUseCase {
  static readonly CONSUMER_NAME = 'purge-tenant-billing';

  constructor(
    private readonly work: TenantPurgeWorkService,
    @Inject(BILLING_TENANT_ERASER) private readonly eraser: IBillingTenantEraser,
  ) {}

  execute(input: PurgeBillingTenantDataUseCaseInput): Promise<PurgeBillingTenantDataUseCaseResult> {
    return this.work.execute({
      tenantId: input.tenantId,
      jobId: input.purgeJobId,
      participant: 'BILLING',
      correlationId: input.correlationId,
      phase: { kind: 'REQUESTED', reason: input.reason },
      work: (session) => this.erase(input.tenantId, session),
    });
  }

  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (let pass = 0; pass < BILLING_VERIFY_MAX_PASSES; pass++) {
      await this.eraseEveryTarget(tenantId, session);
      if (!(await this.anyPendingWork(tenantId))) return;
    }
    throw new TenantPurgeEraserExhaustedError(BILLING_VERIFY_MAX_PASSES);
  }

  private async eraseEveryTarget(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (const table of BILLING_PURGE_TABLES) {
      await session.eraseTable(table, (limit) => this.eraser.eraseBatch(tenantId, table, limit));
    }
  }

  private async anyPendingWork(tenantId: string): Promise<boolean> {
    for (const table of BILLING_PURGE_TABLES) {
      if (await this.eraser.hasPendingWork(tenantId, table)) return true;
    }
    return false;
  }
}
