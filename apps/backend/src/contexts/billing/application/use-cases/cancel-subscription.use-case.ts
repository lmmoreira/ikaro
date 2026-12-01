import { Inject, Injectable } from '@nestjs/common';
import type { BillingCancelResponse } from '@ikaro/types';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { mapSequentially } from '../../../../shared/utils/sequential';
import type { Charge } from '../../domain/charge.aggregate';
import type { Subscription } from '../../domain/subscription.aggregate';
import { resolveCancelAt } from '../helpers/cancel-at.helper';
import { resolveBillingRecipientEmail } from '../helpers/billing-recipient-email.helper';
import { lockOpenCharges } from '../helpers/lock-open-charges.helper';
import { loadSubscriptionForUpdate } from '../helpers/operator-billing.helpers';
import {
  BILLING_ACCOUNT_REPOSITORY,
  IBillingAccountRepository,
} from '../ports/billing-account-repository.port';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { ProviderChargeCancellationService } from '../services/provider-charge-cancellation.service';

export interface CancelSubscriptionUseCaseInput {
  tenantId: string;
  correlationId: string;
}

export type CancelSubscriptionUseCaseResult = BillingCancelResponse;

/** What the transaction decided, for the provider step and the answer. */
interface CancelOutcome {
  result: CancelSubscriptionUseCaseResult;
  /** Charges cancelled locally that the provider knows: cancelled there after commit. */
  providerCancelIds: string[];
}

/**
 * UC-133: the manager cancels the subscription. One transaction in lock order (docs/LOCK_CATALOG.md):
 * B-R1 (the subscription row) → B-C1 on every unpaid charge the cancel closes, in one batched
 * query → the saves, which raise `SubscriptionCancelled` (and, for an immediate cancel,
 * `SubscriptionSuspended`) through the outbox in the same commit. Nothing is refunded.
 *
 * `ACTIVE` and a trial whose first invoice is paid keep access to the end of the last paid period
 * (`resolveCancelAt`), and every unpaid charge for a period starting after it is cancelled. A
 * `PAST_DUE` subscription, an unpaid trial and one whose paid period already ended are suspended
 * at once (reason `CANCELED`) and every open charge is cancelled: nobody is asked to pay for a
 * subscription they just ended. The provider cancel runs after commit through
 * `ProviderChargeCancellationService`, which never throws: a failure leaves the flag for reconcile
 * (UC-133 A2), and the manager sees success once the local save is done. The access cache is
 * invalidated by the subscription repository after commit.
 */
@Injectable()
export class CancelSubscriptionUseCase {
  private readonly logger = new AppLogger(CancelSubscriptionUseCase.name);

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly cancellation: ProviderChargeCancellationService,
  ) {}

  execute(input: CancelSubscriptionUseCaseInput): Promise<CancelSubscriptionUseCaseResult> {
    return this.cancel(input, true);
  }

  private async cancel(
    input: CancelSubscriptionUseCaseInput,
    mayAskAgain: boolean,
  ): Promise<CancelSubscriptionUseCaseResult> {
    const { tenantId, correlationId } = input;
    const outcome = await this.cancelLocked(input);
    if (outcome.providerCancelIds.length === 0) return outcome.result;
    const provider = await this.cancellation
      .execute({ tenantId, chargeIds: outcome.providerCancelIds, correlationId })
      .catch((err: unknown) => {
        this.logger.error(
          'billing_cancel_provider_step_failed: left for reconcile',
          err instanceof Error ? err.stack : String(err),
          { tenantId },
        );
        return null;
      });
    // An invoice the provider says was just paid is the payment, and applying it changed the stored
    // state: the answer is the committed one, not the one decided before the call.
    return provider !== null && provider.paid > 0
      ? this.committedAnswer(input, outcome.result, mayAskAgain)
      : outcome.result;
  }

  // A payment can have undone the cancel itself (an unpaid trial's first invoice paid at the
  // provider reactivates the subscription the cancel had just suspended), so after one the decided
  // answer may no longer be true. The paid period is known now: the manager's cancel is asked once
  // more against the committed state. A failed read is deliberately not swallowed: with the state
  // unknown, a success could report a cancellation that no longer exists, so the request fails and
  // the retry meets the real state (cancelling or suspended: a 409 that says so; reactivated: it
  // cancels again).
  private async committedAnswer(
    input: CancelSubscriptionUseCaseInput,
    decided: CancelSubscriptionUseCaseResult,
    mayAskAgain: boolean,
  ): Promise<CancelSubscriptionUseCaseResult> {
    const fresh = await this.subscriptions.findFreshByTenantId(input.tenantId);
    if (fresh === null) return decided;
    if (fresh.status === 'SUSPENDED') return { status: 'SUSPENDED', cancelAt: null };
    if (fresh.cancelAt !== null) return { cancelAt: fresh.cancelAt.toISOString() };
    return mayAskAgain ? this.cancel(input, false) : decided;
  }

  // The saves stay inline in this callback (the `transactional-save` rule).
  private cancelLocked(input: CancelSubscriptionUseCaseInput): Promise<CancelOutcome> {
    return this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, input.tenantId);
      subscription.assertCancellable();
      const result = await this.decide(subscription, input);
      const locked = await lockOpenCharges(this.charges, input.tenantId, this.closes(subscription));
      const providerCancelIds = locked.filter((charge) => charge.cancelLocally()).map((c) => c.id);
      await mapSequentially(locked, (charge) => this.charges.save(charge));
      await this.subscriptions.save(subscription);
      return { result, providerCancelIds };
    });
  }

  private async decide(
    subscription: Subscription,
    input: CancelSubscriptionUseCaseInput,
  ): Promise<CancelSubscriptionUseCaseResult> {
    const now = this.clock.now();
    const latestPaidEnd = await this.charges.findLatestPaidPeriodEnd(
      input.tenantId,
      subscription.id,
      subscription.paidChargesFrom,
    );
    const cancelAt = resolveCancelAt(subscription, latestPaidEnd, now);
    const account = await this.accounts.findByTenantId(input.tenantId);
    const recipientEmail = resolveBillingRecipientEmail(subscription.exempt, account);
    if (cancelAt === null) {
      subscription.cancelNow(now, input.correlationId, recipientEmail);
      return { status: 'SUSPENDED', cancelAt: null };
    }
    subscription.scheduleCancel(cancelAt, input.correlationId, recipientEmail);
    return { cancelAt: cancelAt.toISOString() };
  }

  // What the cancel closes, decided on the state the aggregate is in now: an immediate cancel has
  // suspended it, so every open charge goes; a scheduled one closes the open charges of a period
  // that starts at or after `cancelledPeriodStart`, and an older unpaid period stays payable.
  private closes(subscription: Subscription): (charge: Charge) => boolean {
    const start = subscription.cancelledPeriodStart;
    if (subscription.status === 'SUSPENDED' || start === null) return () => true;
    return (charge) =>
      charge.kind === 'PERIOD' &&
      charge.periodStart !== null &&
      !charge.periodStart.isBefore(start);
  }
}
