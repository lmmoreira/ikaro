import { Inject, Injectable } from '@nestjs/common';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { mapSequentially } from '../../../../shared/utils/sequential';
import type { Charge } from '../../domain/charge.aggregate';
import { lockOpenCharges } from '../helpers/lock-open-charges.helper';
import {
  BILLING_PROVIDER_REGISTRY,
  type BillingProviderRegistryPort,
} from '../ports/billing-provider.port';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { AmbiguousCreationResolverService } from './ambiguous-creation-resolver.service';
import { ProviderChargeCancellationService } from './provider-charge-cancellation.service';

/** What one attempt on one charge showed, for the pass that decides what to retry. */
export interface ChargeSettleResult {
  /** The provider was unreachable (`UNAVAILABLE`, a failed lookup): counts towards the pass's outage streak. */
  providerDown: boolean;
  /** The provider says the charge is paid and this attempt recorded the payment. */
  paid: boolean;
  /** The provider says the charge is paid but the local state refused the fact. */
  paymentUnverified: boolean;
}

/**
 * The provider side of the PROVIDER purge step for one charge (M27-S11), kept apart from the use
 * case that runs the passes. It reuses the two services that already own the provider calls, and
 * decides nothing about success: the caller re-reads the persisted charge (a cleared flag, a
 * settled creation), never this result.
 */
@Injectable()
export class PurgeProviderChargeSettler {
  constructor(
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(BILLING_PROVIDER_REGISTRY) private readonly registry: BillingProviderRegistryPort,
    private readonly cancellation: ProviderChargeCancellationService,
    private readonly resolver: AmbiguousCreationResolverService,
  ) {}

  /** Whether an adapter serves the tenant's merchant profile: without one no provider call can be made. */
  async hasAdapter(tenantId: string): Promise<boolean> {
    const subscription = await this.subscriptions.findFreshByTenantId(tenantId);
    return (
      subscription !== null && this.registry.tryResolve(subscription.merchantProfileKey) !== null
    );
  }

  /**
   * Cancels every open charge of the tenant locally, so nobody can pay while the step retries. One
   * short transaction in lock order B-R1 then the batched B-C1 (`docs/LOCK_CATALOG.md`: a path that
   * locks several charges takes B-R1 first, as `ApplyChargeFactService` does); a charge a payment
   * settled meanwhile is not open any more and is left alone. No provider I/O inside.
   */
  async cancelOpenLocally(tenantId: string): Promise<void> {
    await this.txManager.run(async () => {
      // A tenant with no subscription has no charges either: nothing to cancel.
      if ((await this.subscriptions.findByTenantIdForUpdate(tenantId)) === null) return;
      const open = await lockOpenCharges(this.charges, tenantId);
      for (const charge of open) charge.cancelLocally();
      await mapSequentially(open, (charge) => this.charges.save(charge));
    });
  }

  /** One attempt, outside any transaction. A failure that is not the provider's is rethrown. */
  async settle(charge: Charge, correlationId: string): Promise<ChargeSettleResult> {
    if (charge.providerCancelPending) return this.cancelAtProvider(charge, correlationId);
    const resolution = await this.resolver.resolve({
      tenantId: charge.tenantId,
      chargeId: charge.id,
      lastAttemptAt: charge.providerCreationLastAttemptAt ?? new Date(0),
      correlationId,
    });
    if (resolution === 'LEFT') return { providerDown: true, paid: false, paymentUnverified: false };
    if (resolution !== 'RESOLVED')
      return { providerDown: false, paid: false, paymentUnverified: false };
    return this.verifyResolved(charge, correlationId);
  }

  // A resolved creation holds the provider's invoice, and the resolver cancels only a payable one: a
  // paid match is stored with no flag and no payment applied, and a local failure of its own cancel
  // is not reported. The charge is flagged and put through the one cancel path, which cancels a
  // cancelled invoice as a no-op, applies a payment through the shared service and rethrows a
  // local error, so none of the three ends as a clean cancellation.
  private async verifyResolved(charge: Charge, correlationId: string): Promise<ChargeSettleResult> {
    const needsCancelRound = await this.txManager.run(async () => {
      const locked = await this.charges.findByIdForUpdate(charge.tenantId, charge.id);
      if (locked === null || locked.status !== 'CANCELED' || locked.providerChargeId === null) {
        return false;
      }
      if (!locked.providerCancelPending) {
        locked.markProviderCancelPending();
        await this.charges.save(locked);
      }
      return true;
    });
    if (!needsCancelRound) return { providerDown: false, paid: false, paymentUnverified: false };
    return this.cancelAtProvider(charge, correlationId);
  }

  private async cancelAtProvider(
    charge: Charge,
    correlationId: string,
  ): Promise<ChargeSettleResult> {
    const { outcomes } = await this.cancellation.execute({
      tenantId: charge.tenantId,
      chargeIds: [charge.id],
      correlationId,
    });
    const [outcome] = outcomes;
    if (outcome?.outcome === 'LOCAL_ERROR') throw outcome.error;
    return {
      providerDown: outcome?.outcome === 'LEFT_FLAGGED' && outcome.reason === 'UNAVAILABLE',
      paid: outcome?.outcome === 'PAID',
      paymentUnverified: outcome?.outcome === 'PAID_UNAPPLIED',
    };
  }
}
