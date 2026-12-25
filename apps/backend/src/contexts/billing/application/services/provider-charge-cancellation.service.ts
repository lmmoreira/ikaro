import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { mapSequentially } from '../../../../shared/utils/sequential';
import type { Charge } from '../../domain/charge.aggregate';
import {
  ChargeAlreadyPaidError,
  ProviderRequestError,
  type ProviderRequestFailure,
} from '../../domain/errors/billing-provider.errors';
import type { Subscription } from '../../domain/subscription.aggregate';
import { resolveBillingRecipientEmail } from '../helpers/billing-recipient-email.helper';
import { isPaidAtProvider, paidFactFromStatus } from '../helpers/charge-status-verification';
import {
  BILLING_ACCOUNT_REPOSITORY,
  IBillingAccountRepository,
} from '../ports/billing-account-repository.port';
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
import { type ApplyChargeFactResult, ApplyChargeFactService } from './apply-charge-fact.service';

export interface CancelProviderChargesCommand {
  tenantId: string;
  /** Charges the caller already cancelled locally and flagged `provider_cancel_pending`, in its own transaction. */
  chargeIds: readonly string[];
  correlationId: string;
}

/**
 * What became of each charge. `CANCELLED`: the provider cancelled it and the flag is cleared.
 * `PAID`: the provider refused because it was just paid, so that charge is the payment and went
 * through `ApplyChargeFactService` (UC-114 step 4). `LEFT_FLAGGED`: the provider failed; the flag
 * stays and reconcile (M26-S07) retries. `SKIPPED`: nothing to do at the provider (not flagged,
 * or the provider never knew the charge). `PAID_UNAPPLIED` and `LOCAL_ERROR` are counted as
 * `leftFlagged`: the provider says the charge is paid but the local state refused the fact
 * (`ILLEGAL`, or the charge is gone), and a failure that is not the provider's (a database error).
 */
export interface CancelProviderChargesResult {
  cancelled: number;
  paid: number;
  leftFlagged: number;
  skipped: number;
  /** One entry per requested charge, in order: what the purge's PROVIDER step (M27-S11) decides from. */
  outcomes: ChargeCancelOutcome[];
}

export type ChargeCancelOutcomeKind =
  'CANCELLED' | 'PAID' | 'PAID_UNAPPLIED' | 'LEFT_FLAGGED' | 'SKIPPED' | 'LOCAL_ERROR';

export interface ChargeCancelOutcome {
  chargeId: string;
  outcome: ChargeCancelOutcomeKind;
  /** The provider's failure for `LEFT_FLAGGED`; `NO_ADAPTER` when no adapter serves the subscription's profile (`SKIPPED`). */
  reason?: ProviderRequestFailure | 'NO_ADAPTER';
  /** The non-provider error behind `LOCAL_ERROR`, for the caller that must propagate it. */
  error?: unknown;
}

type CancelDetail = Omit<ChargeCancelOutcome, 'chargeId'>;

/**
 * The provider side of cancelling charges, shared by the status sweep (a suspension cancels the
 * stale open charge, UC-115) and the later cancel, plan-change and exempt paths (the plan save, the cancel,
 * M25-S15b's exempt hook). The **local** cancel and its `provider_cancel_pending` flag are the
 * caller's, written in the transaction that made the decision; this runs after that commit, outside
 * any transaction except the last short one (B-C1 alone, `docs/LOCK_CATALOG.md`): cancel at the
 * provider, then clear the flag. It never throws: one charge's failure never stops the others, and
 * a charge left flagged is retried by reconcile.
 */
// The fact results that leave the charge paid locally: applied now, or already in that state.
const PAID_APPLIED: ReadonlySet<ApplyChargeFactResult> = new Set([
  'APPLIED',
  'NO_CHANGE',
  'DUPLICATE',
]);

@Injectable()
export class ProviderChargeCancellationService {
  private readonly logger = new AppLogger(ProviderChargeCancellationService.name);

  constructor(
    @Inject(BILLING_PROVIDER_REGISTRY) private readonly registry: BillingProviderRegistryPort,
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    private readonly applyFact: ApplyChargeFactService,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(input: CancelProviderChargesCommand): Promise<CancelProviderChargesResult> {
    const result = { cancelled: 0, paid: 0, leftFlagged: 0, skipped: 0 };
    // Read past the access cache: `exempt` decides whether a paid fact carries a billing email, and
    // an exemption committed a moment ago (the operator's hook calls this service) must be seen.
    const subscription = await this.subscriptions.findFreshByTenantId(input.tenantId);
    if (subscription === null) {
      const outcomes = input.chargeIds.map((chargeId) => ({
        chargeId,
        outcome: 'SKIPPED' as const,
      }));
      return { ...result, skipped: input.chargeIds.length, outcomes };
    }
    const outcomes = await mapSequentially(input.chargeIds, async (chargeId) => ({
      chargeId,
      ...(await this.cancelOne(subscription, chargeId, input).catch((err: unknown) =>
        this.failed(input.tenantId, chargeId, err),
      )),
    }));
    for (const { outcome } of outcomes) {
      if (outcome === 'CANCELLED') result.cancelled += 1;
      else if (outcome === 'PAID') result.paid += 1;
      else if (outcome === 'SKIPPED') result.skipped += 1;
      else result.leftFlagged += 1;
    }
    return { ...result, outcomes };
  }

  private async cancelOne(
    subscription: Subscription,
    chargeId: string,
    input: CancelProviderChargesCommand,
  ): Promise<CancelDetail> {
    const charge = await this.charges.findById(input.tenantId, chargeId);
    if (charge === null || !charge.providerCancelPending || charge.providerChargeId === null) {
      return { outcome: 'SKIPPED' };
    }
    // A key with no adapter yet leaves the flag for a later run, and is no failure.
    const adapter = this.registry.tryResolve(subscription.merchantProfileKey);
    if (adapter === null) {
      this.logger.warn('billing_provider_not_supported: skipped', {
        tenantId: input.tenantId,
        chargeId,
        merchantProfileKey: subscription.merchantProfileKey,
      });
      return { outcome: 'SKIPPED', reason: 'NO_ADAPTER' };
    }
    try {
      await adapter.cancelCharge(charge.providerChargeId);
    } catch (err) {
      if (!(err instanceof ChargeAlreadyPaidError)) throw err;
      return this.settlePaid(adapter, subscription, charge, input);
    }
    await this.clearFlag(input.tenantId, chargeId);
    return { outcome: 'CANCELLED' };
  }

  // The provider refused because the charge was just paid: it is the payment, applied through the
  // one shared service once the provider confirms it (a re-read, never the refusal alone). A re-read
  // that does not confirm leaves the flag for reconcile, and so does a paid fact the local state
  // refuses (`ILLEGAL`) or a charge that is gone: those are `PAID_UNAPPLIED`, never `PAID`.
  private async settlePaid(
    adapter: BillingProviderPort,
    subscription: Subscription,
    charge: Charge,
    input: CancelProviderChargesCommand,
  ): Promise<CancelDetail> {
    const status = await adapter.fetchChargeStatus(charge.providerChargeId!);
    const fact = paidFactFromStatus(status, charge, this.clock.now());
    // A response that says paid but fails verification (a different amount) is an unverified
    // payment, not a failed call; any other response leaves the flag for reconcile.
    if (fact === null)
      return { outcome: isPaidAtProvider(status) ? 'PAID_UNAPPLIED' : 'LEFT_FLAGGED' };
    const account = await this.accounts.findByTenantId(input.tenantId);
    const applied = await this.applyFact.execute({
      tenantId: input.tenantId,
      chargeId: charge.id,
      fact,
      recipientEmail: resolveBillingRecipientEmail(subscription.exempt, account),
      correlationId: input.correlationId,
    });
    return { outcome: PAID_APPLIED.has(applied) ? 'PAID' : 'PAID_UNAPPLIED' };
  }

  // B-C1 alone, on a fresh read: a webhook can have settled the charge since it was cancelled.
  private async clearFlag(tenantId: string, chargeId: string): Promise<void> {
    await this.txManager.run(async () => {
      const locked = await this.charges.findByIdForUpdate(tenantId, chargeId);
      if (locked === null) return;
      locked.clearProviderCancelPending();
      await this.charges.save(locked);
    });
  }

  // One charge's failure never stops the others. A provider failure leaves the flag for the retry;
  // anything else is the caller's own (a database error): it is reported, never mistaken for the provider's.
  private failed(tenantId: string, chargeId: string, err: unknown): CancelDetail {
    this.logger.warn('billing_provider_cancel_failed: left flagged for the retry', {
      tenantId,
      chargeId,
      error: err instanceof Error ? err.message : String(err),
    });
    if (err instanceof ProviderRequestError) return { outcome: 'LEFT_FLAGGED', reason: err.reason };
    return { outcome: 'LOCAL_ERROR', error: err };
  }
}
