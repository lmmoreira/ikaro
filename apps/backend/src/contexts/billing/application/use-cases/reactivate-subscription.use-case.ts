import { Inject, Injectable } from '@nestjs/common';
import type { BillingReactivateResult } from '../dtos/billing-results.dto';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { mapSequentially } from '../../../../shared/utils/sequential';
import type { Charge } from '../../domain/charge.aggregate';
import {
  BillingAddressRequiredError,
  BillingProviderUnavailableError,
} from '../../domain/errors/billing-domain.error';
import { ReactivateNotAllowedError } from '../../domain/errors/subscription-lifecycle.errors';
import type { Subscription } from '../../domain/subscription.aggregate';
import { toOpenCharge } from '../helpers/billing-summary.helper';
import { assertNotPurging } from '../helpers/purge-refusal.helper';
import { lockOpenCharges } from '../helpers/lock-open-charges.helper';
import { loadSubscriptionForUpdate } from '../helpers/operator-billing.helpers';
import {
  BILLING_ACCOUNT_REPOSITORY,
  IBillingAccountRepository,
} from '../ports/billing-account-repository.port';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../ports/tenant-purge-job-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { PeriodChargeIssuer } from '../services/period-charge-issuer.service';
import type { ProviderChargeCreationResult } from '../services/provider-charge-creation.service';
import { ProviderChargeReissueService } from '../services/provider-charge-reissue.service';
import { RecoveryChargePlanner } from '../services/recovery-charge-planner.service';

export interface ReactivateSubscriptionUseCaseInput {
  tenantId: string;
  correlationId: string;
}

export type ReactivateSubscriptionUseCaseResult = BillingReactivateResult;

/** What the transaction left for after commit. */
interface Reactivation {
  /** Open `PERIOD` charges cancelled locally that the provider knows. */
  cancelChargeIds: string[];
  /** The `RECOVERY` charge to make payable (new, or an open one still `PENDING`); `null` for an undone cancel. */
  recoveryChargeId: string | null;
  /** A scheduled cancel was undone and the due date moved back: the issuer issues that period. */
  issuePeriod: boolean;
}

// What a creation attempt may have answered for the manager to be handed what is open now:
// `READY` and `NOT_PENDING` (already payable); `NOT_CLAIMED`, another creator holds the creation
// lease (a second click, or the creation retry job): the charge exists, and `payment-link` answers
// a retryable 503 until its creation completes; `CANCELED` and `EXEMPT`, the charge was closed
// between the commit and the provider call (a plan save re-issued it at the new amount, the
// operator exempted the tenant): the answer is the charge open now, or none. A failure the
// provider reports is not in this set.
const HANDED_OVER: ReadonlySet<ProviderChargeCreationResult> = new Set([
  'READY',
  'NOT_PENDING',
  'NOT_CLAIMED',
  'CANCELED',
  'EXEMPT',
]);

/**
 * UC-134: the manager reactivates. `reactivationPath()` decides under B-R1:
 *
 * - **A scheduled cancel** (within the paid period; once `cancelAt` has passed it is refused with
 *   `CANCELLATION_DUE` until the sweep suspends it): `clearCancel`. The cancelled period's charge
 *   is not rebuilt here: the due date moves back to its start when no live charge holds it, and
 *   `PeriodChargeIssuer` issues it after commit (prices, the address hold, the issue lead and the
 *   provider creation are its rules). No event, no email.
 * - **A payment suspension** (`NON_PAYMENT`, `PAYMENT_REVERSED`, `CANCELED`): every open `PERIOD`
 *   charge is cancelled (locally in the transaction, at the provider after commit) and one
 *   `RECOVERY` charge for one month of the selected plan is inserted `PENDING`, priced today by
 *   `RecoveryChargePlanner`. An already open recovery charge is returned instead
 *   (`UQ_billing_charges_open_recovery`: exactly one), and its provider creation is attempted again.
 *   An incomplete billing identity refuses the request and changes nothing (A6). After commit,
 *   `ProviderChargeReissueService` cancels the old charge and makes the recovery charge payable;
 *   if the provider says the old charge was just paid, that charge is the payment and no recovery
 *   charge remains (A4); a creation that did not complete is a retryable
 *   `BILLING_PROVIDER_UNAVAILABLE` with the charge left `PENDING` for the creation retry (A3).
 *
 * A tenant with a purge requested is refused first, under B-R1 (`assertNotPurging`, UC-134 A1).
 *
 * Lock order: B-R1 → B-C1 (one batched query). The answer never carries a payment URL.
 */
@Injectable()
export class ReactivateSubscriptionUseCase {
  private readonly logger = new AppLogger(ReactivateSubscriptionUseCase.name);

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
    @Inject(TENANT_PURGE_JOB_REPOSITORY) private readonly purgeJobs: ITenantPurgeJobRepository,
    private readonly recoveryPlanner: RecoveryChargePlanner,
    private readonly reissue: ProviderChargeReissueService,
    private readonly issuer: PeriodChargeIssuer,
  ) {}

  async execute(
    input: ReactivateSubscriptionUseCaseInput,
  ): Promise<ReactivateSubscriptionUseCaseResult> {
    const { tenantId, correlationId } = input;
    const done = await this.reactivateLocked(input);
    if (done.issuePeriod) await this.issuePeriod(input);
    // An undone scheduled cancel has no recovery charge: nothing to make payable.
    if (done.recoveryChargeId === null) return { cancelAt: null, openCharge: null };
    const provider = await this.reissue.execute({
      tenantId,
      cancelChargeIds: done.cancelChargeIds,
      createChargeId: done.recoveryChargeId,
      correlationId,
    });
    if (!provider.paid) this.assertPayable(provider.creation);
    return this.respond(tenantId);
  }

  // The saves stay inline in this callback (the `transactional-save` rule).
  private reactivateLocked(input: ReactivateSubscriptionUseCaseInput): Promise<Reactivation> {
    return this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, input.tenantId);
      // A purge requested for the tenant refuses before anything is read or written (UC-134 A1).
      await assertNotPurging(subscription, this.purgeJobs);
      if (subscription.reactivationPath(this.clock.now()) === 'CLEAR_CANCEL') {
        const issuePeriod = await this.clearCancel(subscription);
        await this.subscriptions.save(subscription);
        return { cancelChargeIds: [], recoveryChargeId: null, issuePeriod };
      }
      await this.assertBillableIdentity(input.tenantId);
      const plan = await this.planRecovery(subscription);
      await mapSequentially(plan.toSave, (charge) => this.charges.save(charge));
      return {
        cancelChargeIds: plan.cancelChargeIds,
        recoveryChargeId: plan.recovery.id,
        issuePeriod: false,
      };
    });
  }

  // Clears the cancel and reports whether the due date moved back (so the issuer has a period to
  // issue). A live charge already holding the cancelled period (a late payment recorded on it)
  // keeps the due date where it is, so the issue job never collides with `UQ_billing_charges_period`.
  private async clearCancel(subscription: Subscription): Promise<boolean> {
    const start = subscription.cancelledPeriodStart;
    if (start === null) throw new ReactivateNotAllowedError('NOTHING_TO_REACTIVATE');
    const live = await this.charges.findFirstPeriodCharge(
      subscription.tenantId,
      subscription.id,
      start.value,
    );
    const heldByLiveCharge = live?.periodStart?.value === start.value;
    const dueBefore = subscription.nextDueDate?.value ?? null;
    subscription.clearCancel(!heldByLiveCharge);
    return (subscription.nextDueDate?.value ?? null) !== dueBefore;
  }

  private async assertBillableIdentity(tenantId: string): Promise<void> {
    const account = await this.accounts.findByTenantId(tenantId);
    if (!account?.hasBillableIdentity()) throw new BillingAddressRequiredError();
  }

  // B-C1 on every open charge in one batched, ordered query. The open `RECOVERY` charge, if any,
  // is the one returned; every open `PERIOD` charge is cancelled; a missing one is inserted.
  private async planRecovery(subscription: Subscription): Promise<{
    recovery: Charge;
    cancelChargeIds: string[];
    toSave: Charge[];
  }> {
    const locked = await lockOpenCharges(this.charges, subscription.tenantId);
    const existing = locked.find((charge) => charge.kind === 'RECOVERY') ?? null;
    const stale = locked.filter((charge) => charge.kind !== 'RECOVERY');
    const cancelChargeIds = stale.filter((charge) => charge.cancelLocally()).map((c) => c.id);
    const recovery =
      existing ?? (await this.recoveryPlanner.planReplacing(subscription, this.clock.now()));
    // The stale charges are saved first: the recovery charge's unique index is the backstop, not a
    // reason to order the writes.
    return {
      recovery,
      cancelChargeIds,
      toSave: existing === null ? [...stale, recovery] : stale,
    };
  }

  private async issuePeriod(input: ReactivateSubscriptionUseCaseInput): Promise<void> {
    await this.issuer
      .execute({ tenantId: input.tenantId, correlationId: input.correlationId })
      .catch((err: unknown) => {
        this.logger.error(
          'billing_reactivate_period_issue_failed: left for the issue job',
          err instanceof Error ? err.stack : String(err),
          { tenantId: input.tenantId },
        );
      });
  }

  // A held charge is an identity problem, anything else a provider that could not finish: the
  // charge stays `PENDING` and the creation retry (or the manager's next click) completes it.
  private assertPayable(creation: ProviderChargeCreationResult | null): void {
    if (creation !== null && HANDED_OVER.has(creation)) return;
    if (creation === 'HELD') throw new BillingAddressRequiredError();
    throw new BillingProviderUnavailableError(creation ?? 'creation failed');
  }

  // The committed state after the provider steps: the open recovery charge, or none when the old
  // charge turned out to be the payment.
  private async respond(tenantId: string): Promise<ReactivateSubscriptionUseCaseResult> {
    const fresh = await this.subscriptions.findFreshByTenantId(tenantId);
    const open =
      fresh === null ? null : await this.charges.findOpenRecoveryBySubscription(tenantId, fresh.id);
    return { cancelAt: null, openCharge: open ? toOpenCharge(open, this.clock.now()) : null };
  }
}
