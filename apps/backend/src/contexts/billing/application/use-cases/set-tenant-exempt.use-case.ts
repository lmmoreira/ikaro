import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { mapSequentially } from '../../../../shared/utils/sequential';
import type { Charge } from '../../domain/charge.aggregate';
import { OperatorAudit } from '../../domain/operator-audit';
import type { Subscription } from '../../domain/subscription.aggregate';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import { ProviderChargeCancellationService } from '../services/provider-charge-cancellation.service';
import { BILLING_PLATFORM_PORT, type IBillingPlatformPort } from '../ports/billing-platform.port';
import {
  BILLING_PROVISIONING_CONFIG,
  type BillingProvisioningConfig,
} from '../ports/billing-provisioning-config.port';
import {
  IOperatorAuditRepository,
  OPERATOR_AUDIT_REPOSITORY,
} from '../ports/operator-audit-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import {
  loadSubscriptionForUpdate,
  type OperatorBillingStateResult,
  toOperatorBillingState,
} from '../helpers/operator-billing.helpers';

export interface SetTenantExemptUseCaseInput {
  tenantId: string;
  operator: string;
  reason: string;
  exempt: boolean;
  /** The request's correlation id (set by the correlation middleware), carried onto the events. */
  correlationId: string;
}

export type SetTenantExemptUseCaseResult = OperatorBillingStateResult;

/**
 * UC-137: sets or clears free access. Set: `ACTIVE`, exempt, every feature open-ended (a suspended
 * tenant is reactivated without payment and raises `SubscriptionReactivated`). Clear: a fresh
 * trial window; refused (`403 BILLING_EXEMPT_PROTECTED`) for Ikaro's own tenant. The use case
 * resolves `isPlatformOwner` from the tenant's slug; the aggregate never reads configuration.
 * Setting `exempt` also cancels every open charge (UC-137 step 1, M26-S20): locally in the same
 * transaction (B-R1 → B-C1, one batched query), at the provider after commit through
 * `ProviderChargeCancellationService`, which never throws (a failure is left for reconcile). It
 * raises no email-triggering event: an exempt subscription resolves no recipient.
 */
@Injectable()
export class SetTenantExemptUseCase {
  private readonly logger = new AppLogger(SetTenantExemptUseCase.name);

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(OPERATOR_AUDIT_REPOSITORY) private readonly audits: IOperatorAuditRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
    @Inject(BILLING_PLATFORM_PORT) private readonly platform: IBillingPlatformPort,
    @Inject(BILLING_PROVISIONING_CONFIG) private readonly config: BillingProvisioningConfig,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    private readonly cancellation: ProviderChargeCancellationService,
  ) {}

  async execute(input: SetTenantExemptUseCaseInput): Promise<SetTenantExemptUseCaseResult> {
    // A cross-context read, outside the transaction: never I/O inside the locked section.
    // Only a clear needs it: the owner tenant is the one that is never un-exempted.
    const isPlatformOwner = !input.exempt && (await this.isPlatformOwner(input.tenantId));
    const done = await this.setLocked(input, isPlatformOwner);
    if (done.providerCancelIds.length > 0) {
      await this.cancellation
        .execute({
          tenantId: input.tenantId,
          chargeIds: done.providerCancelIds,
          correlationId: input.correlationId,
        })
        .catch((err: unknown) => {
          this.logger.error(
            'billing_exempt_provider_cancel_failed: left for reconcile',
            err instanceof Error ? err.stack : String(err),
            { tenantId: input.tenantId },
          );
        });
    }
    return done.result;
  }

  // The saves stay inline in this callback (the `transactional-save` rule).
  private setLocked(
    input: SetTenantExemptUseCaseInput,
    isPlatformOwner: boolean,
  ): Promise<{ result: SetTenantExemptUseCaseResult; providerCancelIds: string[] }> {
    return this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, input.tenantId);
      const now = this.clock.now();
      const changed = input.exempt
        ? subscription.setExempt(now, input.operator, input.correlationId)
        : subscription.clearExempt(now, input.operator, isPlatformOwner);
      let providerCancelIds: string[] = [];
      if (changed) {
        const open = input.exempt ? await this.lockOpenCharges(subscription) : [];
        providerCancelIds = open.filter((charge) => charge.cancelLocally()).map((c) => c.id);
        await mapSequentially(open, (charge) => this.charges.save(charge));
        await this.subscriptions.save(subscription);
        await this.audits.save(
          OperatorAudit.record({
            tenantId: input.tenantId,
            actor: input.operator,
            action: 'SET_EXEMPT',
            reason: input.reason,
            details: { exempt: input.exempt },
            now,
          }),
        );
      }
      return { result: toOperatorBillingState(subscription), providerCancelIds };
    });
  }

  // B-C1 after B-R1, one batched query; a charge a payment settled meanwhile is left alone.
  private async lockOpenCharges(subscription: Subscription): Promise<Charge[]> {
    const open = await this.charges.findOpenByTenant(subscription.tenantId);
    if (open.length === 0) return [];
    const locked = await this.charges.findByIdsForUpdate(
      subscription.tenantId,
      open.map((charge) => charge.id),
    );
    return locked.filter((charge) => charge.open);
  }

  private async isPlatformOwner(tenantId: string): Promise<boolean> {
    const { platformOwnerSlug } = this.config;
    if (platformOwnerSlug === null) return false;
    const info = await this.platform.getTenantInfo(tenantId);
    return info.slug === platformOwnerSlug;
  }
}
