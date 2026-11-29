import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import {
  AMBIGUOUS_CREATION_GRACE_MINUTES,
  AMBIGUOUS_CREATION_WAIT_CAP_HOURS,
  PROVIDER_CREATION_LEASE_MINUTES,
} from '../../domain/billing-constants';
import type { Charge } from '../../domain/charge.aggregate';
import { ChargeAlreadyPaidError } from '../../domain/errors/billing-provider.errors';
import { providerOfMerchantProfileKey } from '../../domain/merchant-profile-key';
import type { NormalizedChargeStatus } from '../../domain/provider-events';
import {
  BILLING_PROVIDER_REGISTRY,
  type BillingProviderPort,
  type BillingProviderRegistryPort,
} from '../ports/billing-provider.port';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { ProviderChargeCancellationService } from './provider-charge-cancellation.service';

export interface ResolveAmbiguousCreationCommand {
  tenantId: string;
  chargeId: string;
  /** The instant of the creation attempt that selected the charge (the selector's own read). */
  lastAttemptAt: Date;
  correlationId: string;
}

/**
 * What became of one charge. `RESOLVED`: the provider's invoice was found and stored, and cancelled
 * when it was still payable. `ABANDONED`: the provider holds nothing, so the charge is `FAILED` and
 * leaves every selector. `WAITING`: nothing found yet, and the attempt is too recent to trust that
 * (the provider's list may lag), so the charge stays selected. `LEFT`: the lookup or a duplicate's
 * cancel failed; nothing was stored, so the next run starts again. `SKIPPED`: not ambiguous any
 * more, or no adapter serves its profile. None of them throws.
 */
export type AmbiguousCreationResolution = 'RESOLVED' | 'ABANDONED' | 'WAITING' | 'LEFT' | 'SKIPPED';

// A provider charge the payer can still pay: the only state worth cancelling.
const PAYABLE_STATES: ReadonlySet<NormalizedChargeStatus['state']> = new Set([
  'PENDING',
  'OVERDUE',
]);

/**
 * TD64: a charge cancelled while its provider creation call was in flight, whose process died
 * before the provider's answer was stored, may have a payable invoice at the provider that nothing
 * knows about. This finds it by our charge id (the `externalReference`) and settles the charge:
 * every payable match is cancelled at the provider, the first one is stored and goes through the
 * existing cancel path (`ProviderChargeCancellationService`), and a charge the provider never saw
 * is marked `FAILED` once the lookup can be trusted. It never calls `createCharge`, so it can never
 * issue a second invoice. Lookups and cancels run outside any transaction; the two writes are each
 * their own short transaction on B-C1 alone (docs/LOCK_CATALOG.md).
 */
@Injectable()
export class AmbiguousCreationResolverService {
  private readonly logger = new AppLogger(AmbiguousCreationResolverService.name);

  constructor(
    @Inject(BILLING_PROVIDER_REGISTRY) private readonly registry: BillingProviderRegistryPort,
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    private readonly cancellation: ProviderChargeCancellationService,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async resolve(command: ResolveAmbiguousCreationCommand): Promise<AmbiguousCreationResolution> {
    const { tenantId, chargeId } = command;
    const charge = await this.charges.findById(tenantId, chargeId);
    if (charge === null || !isAmbiguous(charge)) return 'SKIPPED';
    const subscription = await this.subscriptions.findByTenantId(tenantId);
    if (subscription === null) return 'SKIPPED';
    const adapter = this.registry.tryResolve(subscription.merchantProfileKey);
    if (adapter === null) {
      this.logger.warn('billing_provider_not_supported: skipped', {
        tenantId,
        chargeId,
        merchantProfileKey: subscription.merchantProfileKey,
      });
      return 'SKIPPED';
    }

    let matches: NormalizedChargeStatus[];
    try {
      // The reference is a label, not a key: keep only the charges that carry exactly our id.
      matches = (await adapter.findChargeByReference(chargeId)).filter(
        (found) => found.externalReference === chargeId,
      );
    } catch (err) {
      return this.left(command, 'the provider lookup failed', err);
    }
    if (matches.length === 0) return this.nothingFound(command);
    return this.found(
      command,
      adapter,
      providerOfMerchantProfileKey(subscription.merchantProfileKey),
      matches,
    );
  }

  // The provider's list may lag a write whose answer we never saw, so "nothing found" is trusted only
  // once the attempt is older than the lease plus the grace margin.
  private async nothingFound(
    command: ResolveAmbiguousCreationCommand,
  ): Promise<AmbiguousCreationResolution> {
    const trustAfter =
      (PROVIDER_CREATION_LEASE_MINUTES + AMBIGUOUS_CREATION_GRACE_MINUTES) * 60_000;
    if (this.clock.now().getTime() - command.lastAttemptAt.getTime() < trustAfter) return 'WAITING';
    const abandoned = await this.txManager.run(async () => {
      const locked = await this.charges.findByIdForUpdate(command.tenantId, command.chargeId);
      if (locked === null || !isAmbiguous(locked)) return false;
      locked.markCreationAbandoned();
      await this.charges.save(locked);
      return true;
    });
    return abandoned ? 'ABANDONED' : 'SKIPPED';
  }

  private async found(
    command: ResolveAmbiguousCreationCommand,
    adapter: BillingProviderPort,
    provider: ReturnType<typeof providerOfMerchantProfileKey>,
    matches: readonly NormalizedChargeStatus[],
  ): Promise<AmbiguousCreationResolution> {
    const payable = matches.filter((match) => PAYABLE_STATES.has(match.state));
    const primary = payable[0] ?? matches[0];
    if (matches.length > 1) {
      this.logger.warn('billing_ambiguous_creation_duplicates: every payable match is cancelled', {
        tenantId: command.tenantId,
        chargeId: command.chargeId,
        matches: matches.length,
      });
    }
    // The duplicates go first, and the charge keeps its ambiguity until they are gone: once the
    // primary is stored nothing would ever look for them again.
    for (const duplicate of payable.slice(1)) {
      const cancelled = await this.cancelDuplicate(command, adapter, duplicate.providerChargeId);
      if (!cancelled) return this.left(command, 'a duplicate could not be cancelled');
    }
    const stored = await this.txManager.run(async () => {
      const locked = await this.charges.findByIdForUpdate(command.tenantId, command.chargeId);
      if (locked === null || !isAmbiguous(locked)) return false;
      locked.markCreationResolved(provider, primary.providerChargeId);
      // A paid or already cancelled invoice has nothing to cancel: the webhook settles a payment.
      if (PAYABLE_STATES.has(primary.state)) locked.markProviderCancelPending();
      await this.charges.save(locked);
      return true;
    });
    if (!stored) return 'SKIPPED';
    if (PAYABLE_STATES.has(primary.state)) {
      await this.cancellation.execute({
        tenantId: command.tenantId,
        chargeIds: [command.chargeId],
        correlationId: command.correlationId,
      });
    }
    return 'RESOLVED';
  }

  // A duplicate the provider reports as paid is a payment, never cancelled here; any other failure
  // leaves the whole charge for the next run (a cancel of an already cancelled charge is a no-op).
  private async cancelDuplicate(
    command: ResolveAmbiguousCreationCommand,
    adapter: BillingProviderPort,
    providerChargeId: string,
  ): Promise<boolean> {
    try {
      await adapter.cancelCharge(providerChargeId);
    } catch (err) {
      if (err instanceof ChargeAlreadyPaidError) return true;
      this.logger.warn('billing_ambiguous_creation_duplicate_cancel_failed: left for the retry', {
        tenantId: command.tenantId,
        chargeId: command.chargeId,
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
    return true;
  }

  // A charge that cannot be settled stays selected. Past the cap the replacement it holds back has
  // already proceeded, so an operator has to look.
  private left(
    command: ResolveAmbiguousCreationCommand,
    reason: string,
    err?: unknown,
  ): AmbiguousCreationResolution {
    const context = {
      tenantId: command.tenantId,
      chargeId: command.chargeId,
      reason,
      error: err instanceof Error ? err.message : undefined,
    };
    const capMs = AMBIGUOUS_CREATION_WAIT_CAP_HOURS * 3_600_000;
    if (this.clock.now().getTime() - command.lastAttemptAt.getTime() > capMs) {
      this.logger.error(
        'billing_ambiguous_creation_unresolved',
        err instanceof Error ? err.stack : undefined,
        context,
      );
    } else {
      this.logger.warn('billing_ambiguous_creation_left: retried by the next run', context);
    }
    return 'LEFT';
  }
}

function isAmbiguous(charge: Charge): boolean {
  return (
    charge.status === 'CANCELED' &&
    charge.providerCreationStatus === 'PENDING' &&
    charge.providerChargeId === null
  );
}
