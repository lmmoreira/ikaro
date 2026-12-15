import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import type { Charge } from '../../domain/charge.aggregate';
import type { ProviderEvent } from '../../domain/provider-event';
import type { Subscription } from '../../domain/subscription.aggregate';
import {
  applyChargeFact,
  type ChargeFact,
  type ChargeFactContext,
  type ChargeFactOutcome,
  type ChargeFactResult,
} from '../helpers/charge-fact';
import { loadSubscriptionForUpdate } from '../helpers/operator-billing.helpers';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import {
  IProviderEventRepository,
  PROVIDER_EVENT_REPOSITORY,
} from '../ports/provider-event-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { RecoveryChargePlanner } from './recovery-charge-planner.service';

export interface ApplyChargeFactInput {
  tenantId: string;
  chargeId: string;
  fact: ChargeFact;
  /** The billing email resolved before the transaction (`resolveBillingRecipientEmail`). */
  recipientEmail: string | null;
  correlationId: string;
  /**
   * The webhook inbox row, inserted as the first write of the same transaction (UC-114 step 2):
   * `DUPLICATE` when it was already there. Reconcile and the other callers pass none.
   */
  inbox?: ProviderEvent;
}

export type ApplyChargeFactResult = ChargeFactResult | 'DUPLICATE' | 'CHARGE_NOT_FOUND';

export interface ApplyChargeFactReport {
  result: ApplyChargeFactResult;
  /** The `RECOVERY` charge a reversal inserted `PENDING` in the same transaction, to create at the provider after commit. */
  recoveryChargeId: string | null;
  /** A `CANCELED` charge was paid and is the payment (UC-114 step 4). */
  revived: boolean;
  /** The subscription's plan rows were moved to match the revived charge's lines. */
  realigned: boolean;
  /** The open replacement charge the revival made unnecessary, cancelled in the same transaction. */
  cancelledReplacementId: string | null;
  /** A payment landed for a tenant with a purge requested (M27-S03b): logged after commit, the money is returned by hand. */
  paymentDuringPurge: boolean;
  /** Set when this call made the charge `PAID` (not a duplicate, a no-op or a refunded double payment). */
  paid: PaidCharge | null;
}

/** What `billing_charge_paid` reports, kept out of the transaction so only a commit logs it. */
interface PaidCharge {
  readonly kind: Charge['kind'];
  readonly paidAt: Date;
  readonly appliedAt: Date;
  readonly reactivated: boolean;
}

interface FollowUps {
  /** The open `RECOVERY` charge the stale payment made unnecessary, cancelled. */
  cancelledRecovery: Charge | null;
  /** The open replacement of a revived charge (same period start, or the open recovery charge), cancelled. */
  cancelledReplacement: Charge | null;
  /** The `RECOVERY` charge a reversal made necessary, inserted `PENDING`. */
  newRecovery: Charge | null;
}

function periodSiblingState(replacement: Charge | null): ChargeFactContext['periodSibling'] {
  if (replacement?.kind !== 'PERIOD') return 'NONE';
  return replacement.open ? 'OPEN' : 'SETTLED';
}

const NOTHING_APPLIED: Omit<ApplyChargeFactReport, 'result'> = {
  recoveryChargeId: null,
  revived: false,
  realigned: false,
  cancelledReplacementId: null,
  paymentDuringPurge: false,
  paid: null,
};

/**
 * M26-D1: the one place a provider-verified paid / refunded / charged-back fact becomes a local
 * charge and subscription change (the webhook now, reconcile and the on-demand refresh later). One
 * transaction, B-R1 then B-C1: the subscription row, then the charge row, then the writes, each
 * aggregate draining its own events into the outbox in that transaction. It performs no provider
 * I/O: the caller re-read the provider **before** calling. The access cache is evicted by the
 * cached subscription repository after commit, so there is no explicit invalidation here.
 */
@Injectable()
export class ApplyChargeFactService {
  private readonly logger = new AppLogger(ApplyChargeFactService.name);

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(PROVIDER_EVENT_REPOSITORY) private readonly providerEvents: IProviderEventRepository,
    private readonly planner: RecoveryChargePlanner,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(input: ApplyChargeFactInput): Promise<ApplyChargeFactResult> {
    return (await this.executeWithReport(input)).result;
  }

  /**
   * `execute`, plus what the caller needs after commit: the id of the `RECOVERY` charge a reversal
   * inserted `PENDING` in this transaction (`null` when none was), which the caller makes payable at
   * the provider outside any transaction, and what a revival did: a cancelled charge that was paid
   * (`revived`), whether it moved the plan rows (`realigned`) and which open replacement it cancelled.
   */
  async executeWithReport(input: ApplyChargeFactInput): Promise<ApplyChargeFactReport> {
    const report = await this.applyInTransaction(input);
    // After the commit, so a rolled-back or redelivered application never logs a payment twice.
    this.logPaid(input, report);
    this.logPaymentDuringPurge(input, report);
    return report;
  }

  private applyInTransaction(input: ApplyChargeFactInput): Promise<ApplyChargeFactReport> {
    return this.txManager.run(async () => {
      if (input.inbox && !(await this.providerEvents.insertIfAbsent(input.inbox))) {
        return { ...NOTHING_APPLIED, result: 'DUPLICATE' };
      }
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, input.tenantId);
      const charge = await this.charges.findByIdForUpdate(input.tenantId, input.chargeId);
      if (charge === null) return { ...NOTHING_APPLIED, result: 'CHARGE_NOT_FOUND' };
      const replacement = await this.replacementOf(subscription, charge);
      const ctx: ChargeFactContext = {
        now: this.clock.now(),
        correlationId: input.correlationId,
        recipientEmail: input.recipientEmail,
        periodSibling: periodSiblingState(replacement),
      };
      const outcome = applyChargeFact(charge, subscription, input.fact, ctx);
      const followUps = await this.followUps(outcome, subscription, replacement, ctx.now);
      // The replacement is cancelled first: `UQ_billing_charges_period` allows one non-cancelled
      // charge per period, so the revived charge cannot become `PAID` while its replacement is open.
      if (followUps.cancelledReplacement) await this.charges.save(followUps.cancelledReplacement);
      if (outcome.chargeChanged) await this.charges.save(charge);
      if (outcome.subscriptionChanged) await this.subscriptions.save(subscription);
      if (followUps.cancelledRecovery) await this.charges.save(followUps.cancelledRecovery);
      if (followUps.newRecovery) await this.charges.save(followUps.newRecovery);
      this.logOutcome(input, outcome, followUps.cancelledReplacement);
      return {
        result: outcome.result,
        recoveryChargeId: followUps.newRecovery?.id ?? null,
        revived: outcome.revived,
        realigned: outcome.realigned,
        cancelledReplacementId: followUps.cancelledReplacement?.id ?? null,
        paymentDuringPurge: outcome.paymentDuringPurge,
        paid: this.paidOf(input, outcome, charge, ctx.now),
      };
    });
  }

  // A payment that really made the charge `PAID`: a recorded-`REFUNDED` double payment, a
  // payment held by a sibling, a duplicate and a no-op are not one.
  private paidOf(
    input: ApplyChargeFactInput,
    outcome: ChargeFactOutcome,
    charge: Charge,
    appliedAt: Date,
  ): PaidCharge | null {
    if (
      input.fact.type !== 'PAID' ||
      outcome.result !== 'APPLIED' ||
      outcome.doublePaid ||
      outcome.paymentDuringPurge
    ) {
      return null;
    }
    return {
      kind: charge.kind,
      paidAt: input.fact.paidAt,
      appliedAt,
      reactivated: outcome.reactivated,
    };
  }

  // UC-132 A7: a payment landed after the purge was requested. It is recorded and the purge goes on;
  // Ikaro does not refund, so the operator returns it by hand (`docs/RUNBOOKS.md` § Purge). The alert
  // reads this line; after the commit, so a rolled-back or redelivered application logs nothing twice.
  private logPaymentDuringPurge(input: ApplyChargeFactInput, report: ApplyChargeFactReport): void {
    if (!report.paymentDuringPurge) return;
    this.logger.warn('billing_payment_during_purge: return the payment by hand', {
      tenantId: input.tenantId,
      chargeId: input.chargeId,
      correlationId: input.correlationId,
      source: input.inbox ? 'WEBHOOK' : 'PROVIDER_READ',
    });
  }

  // M26-S36: the one source line of the "paid with no manual action" and "payment to reactivation
  // time" KPIs. `WEBHOOK` when the delivery's inbox row was written in the transaction; every other
  // caller (reconcile, the sweep's re-read, the on-demand refresh, a cancel that found the charge
  // paid) is a provider read, which the webhook should have beaten. `lagMs` (`appliedAt − paidAt`)
  // is the number the dashboard's log-based metric extracts, because a metric cannot subtract the
  // two ISO strings.
  private logPaid(input: ApplyChargeFactInput, report: ApplyChargeFactReport): void {
    if (report.paid === null) return;
    this.logger.log('billing_charge_paid', {
      tenantId: input.tenantId,
      chargeId: input.chargeId,
      correlationId: input.correlationId,
      source: input.inbox ? 'WEBHOOK' : 'PROVIDER_READ',
      kind: report.paid.kind,
      paidAt: report.paid.paidAt.toISOString(),
      appliedAt: report.paid.appliedAt.toISOString(),
      lagMs: report.paid.appliedAt.getTime() - report.paid.paidAt.getTime(),
      reactivated: report.paid.reactivated,
    });
  }

  // Reads and builds only (a `save()` stays inline in `execute`'s transaction callback).
  private async followUps(
    outcome: ChargeFactOutcome,
    subscription: Subscription,
    replacement: Charge | null,
    now: Date,
  ): Promise<FollowUps> {
    // Independent: one payment can end a payment suspension (the open recovery charge is stale) and
    // also revive a cancelled charge (its replacement is a second charge for the same period).
    return {
      cancelledRecovery: outcome.staleRecoveryPaid
        ? await this.cancelOpenRecovery(subscription)
        : null,
      cancelledReplacement: outcome.revived
        ? await this.cancelReplacement(subscription, replacement)
        : null,
      newRecovery: outcome.suspendedByReversal ? await this.planner.plan(subscription, now) : null,
    };
  }

  // The charge that replaced a cancelled one (a plan save or a reactivate issued it): the
  // non-cancelled `PERIOD` charge of the same period start (open or already settled), or the open
  // `RECOVERY` charge. Read before the fact is applied.
  private async replacementOf(subscription: Subscription, charge: Charge): Promise<Charge | null> {
    if (charge.status !== 'CANCELED') return null;
    if (charge.kind === 'RECOVERY') {
      return this.charges.findOpenRecoveryBySubscription(subscription.tenantId, subscription.id);
    }
    const sibling = await this.charges.findFirstPeriodCharge(
      subscription.tenantId,
      subscription.id,
      charge.periodStart!.value,
    );
    return sibling?.periodStart?.value === charge.periodStart!.value ? sibling : null;
  }

  // The revived charge is the payment, so its replacement buys nothing: cancelled here, and at the
  // provider by the retry job when it got there.
  private async cancelReplacement(
    subscription: Subscription,
    replacement: Charge | null,
  ): Promise<Charge | null> {
    if (replacement === null) return null;
    return this.lockAndCancelOpen(subscription.tenantId, replacement.id);
  }

  // The stale charge was the payment (UC-114 step 4): the recovery charge issued next to it is
  // cancelled locally; when it already reached the provider, the retry job cancels it there.
  private async cancelOpenRecovery(subscription: Subscription): Promise<Charge | null> {
    const open = await this.charges.findOpenRecoveryBySubscription(
      subscription.tenantId,
      subscription.id,
    );
    if (open === null) return null;
    return this.lockAndCancelOpen(subscription.tenantId, open.id);
  }

  // One more charge lock after the first, always under B-R1 (`docs/LOCK_CATALOG.md` B-C1): the charge
  // is re-read under the lock, cancelled locally and flagged for the provider-cancel retry when it
  // already reached the provider.
  private async lockAndCancelOpen(tenantId: string, chargeId: string): Promise<Charge | null> {
    const locked = await this.charges.findByIdForUpdate(tenantId, chargeId);
    if (!locked?.open) return null;
    locked.cancel();
    if (locked.providerChargeId !== null) locked.markProviderCancelPending();
    return locked;
  }

  private logOutcome(
    input: ApplyChargeFactInput,
    outcome: ChargeFactOutcome,
    cancelledReplacement: Charge | null,
  ): void {
    const context = {
      tenantId: input.tenantId,
      chargeId: input.chargeId,
      fact: input.fact.type,
      result: outcome.result,
      correlationId: input.correlationId,
    };
    if (outcome.revived) {
      this.logger.log(
        'billing_charge_revived: the paid window keeps the plan the charge was issued for',
        {
          ...context,
          realigned: outcome.realigned,
          cancelledReplacementId: cancelledReplacement?.id ?? null,
        },
      );
    }
    if (outcome.result === 'ILLEGAL') {
      this.logger.warn('billing_charge_fact_illegal: left to reconcile', context);
    }
    if (outcome.doublePaid) {
      this.logger.warn(
        'billing_double_payment: refund the second payment in the provider console',
        context,
      );
    }
  }
}
