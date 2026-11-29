import { Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { ProviderChargeCancellationService } from './provider-charge-cancellation.service';
import {
  type ProviderChargeCreationResult,
  ProviderChargeCreationService,
} from './provider-charge-creation.service';

export interface ReissueAtProviderCommand {
  tenantId: string;
  /** Charges the caller already cancelled locally and flagged `provider_cancel_pending`, in its own transaction. */
  cancelChargeIds: readonly string[];
  /** The replacement the caller inserted `PENDING` in that same transaction; `null` when none was inserted. */
  createChargeId: string | null;
  correlationId: string;
}

export interface ReissueAtProviderResult {
  /** The provider refused a cancel because that charge was just paid: it is the payment, applied through `ApplyChargeFactService`. */
  paid: boolean;
  /** What the creation attempt became; `null` when none was made (no replacement, the old charge was paid, or the attempt threw). */
  creation: ProviderChargeCreationResult | null;
}

/**
 * The provider half of replacing an unpaid charge (UC-136 main flow 3 and A14, M26-D3), shared by
 * the plan save and the cancel / reactivate stories: after the caller's transaction committed the
 * local cancel and the replacement `PENDING`, and outside any transaction, cancel the old charge
 * at the provider and then make the replacement payable. When the provider says the old charge was
 * just paid, that charge is the payment and the replacement was already cancelled by
 * `ApplyChargeFactService`'s alignment, so no creation is attempted. It never throws: a cancel left
 * flagged is retried by reconcile, a replacement left `PENDING` by the creation retry.
 */
@Injectable()
export class ProviderChargeReissueService {
  private readonly logger = new AppLogger(ProviderChargeReissueService.name);

  constructor(
    private readonly cancellation: ProviderChargeCancellationService,
    private readonly creation: ProviderChargeCreationService,
  ) {}

  async execute(command: ReissueAtProviderCommand): Promise<ReissueAtProviderResult> {
    const { tenantId, correlationId } = command;
    let paid = false;
    if (command.cancelChargeIds.length > 0) {
      const cancelled = await this.cancellation
        .execute({ tenantId, chargeIds: command.cancelChargeIds, correlationId })
        .catch((err: unknown) => this.logFailure('cancel', tenantId, err));
      paid = (cancelled?.paid ?? 0) > 0;
    }
    if (paid || command.createChargeId === null) return { paid, creation: null };
    const creation = await this.creation
      .execute({ tenantId, chargeId: command.createChargeId, correlationId })
      .catch((err: unknown) => this.logFailure('creation', tenantId, err));
    return { paid, creation: creation ?? null };
  }

  private logFailure(step: 'cancel' | 'creation', tenantId: string, err: unknown): null {
    this.logger.error(
      `billing_reissue_${step}_failed: left for the retry`,
      err instanceof Error ? err.stack : String(err),
      { tenantId },
    );
    return null;
  }
}
