import { Inject, Injectable } from '@nestjs/common';
import type { BillingPlanSaveResult } from '../dtos/billing-results.dto';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  BOOKABLE_UNTIL_LOCK_PORT,
  type BookableUntilLockPort,
} from '../../../../shared/ports/bookable-until-lock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { localDateStartUTC, todayInTimezone } from '../../../../shared/utils/calendar-date';
import { mapSequentially } from '../../../../shared/utils/sequential';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import type { Charge } from '../../domain/charge.aggregate';
import {
  BillingAddressRequiredError,
  BillingTenantNotFoundError,
  FeatureInUseError,
  PlanChangeNotAllowedError,
} from '../../domain/errors/billing-domain.error';
import type { SelectionEntry } from '../../domain/plan-selection';
import type { Subscription } from '../../domain/subscription.aggregate';
import { toOpenCharge } from '../helpers/billing-summary.helper';
import { resolveBillingRecipientEmail } from '../helpers/billing-recipient-email.helper';
import { loadSubscriptionForUpdate } from '../helpers/operator-billing.helpers';
import { pricingDate, readNextPeriodPaid } from '../helpers/plan-timing.helper';
import { quoteSelection } from '../helpers/selection-quote.helper';
import {
  BILLING_ACCOUNT_REPOSITORY,
  IBillingAccountRepository,
} from '../ports/billing-account-repository.port';
import { BILLING_BOOKING_PORT, type IBillingBookingPort } from '../ports/billing-booking.port';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import {
  FEATURE_PRICE_REPOSITORY,
  IFeaturePriceRepository,
} from '../ports/feature-price-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { PeriodChargeIssuer } from '../services/period-charge-issuer.service';
import {
  type ChargeReissue,
  PlanChangeChargePlanner,
} from '../services/plan-change-charge-planner.service';
import { ProviderChargeReissueService } from '../services/provider-charge-reissue.service';

export interface SavePlanUseCaseInput {
  tenantId: string;
  /** The proposed FINAL selection, already shape-checked by `PlanPreviewSchema`. */
  items: SelectionEntry[];
  /** The manager's staff id, recorded on the plan rows this save writes. */
  actorId: string;
  correlationId: string;
}

export type SavePlanUseCaseResult = BillingPlanSaveResult;

/** What validation decided under the lock: where the plan takes effect and what it costs there. */
interface PlanDecision {
  /** The next unpaid period's start; `null` while suspended for payment (it applies at the payment). */
  effectiveFrom: CalendarDate | null;
  totalMinor: number;
  recipientEmail: string | null;
}

/** What the transaction left for after commit. */
interface SavedPlan {
  cancelChargeIds: string[];
  replacementChargeId: string | null;
  issueFirstInvoice: boolean;
}

interface LockedChange {
  charges: Charge[];
  subscriptionChanged: boolean;
  saved: SavedPlan;
}

const NOTHING_SAVED: SavedPlan = {
  cancelChargeIds: [],
  replacementChargeId: null,
  issueFirstInvoice: false,
};

/**
 * UC-136 main flow 3 and A1-A14: persists the manager's plan choice. One transaction, in lock
 * order (docs/LOCK_CATALOG.md): B-R1 (the subscription row) → B-U1 exclusive, only when BOOKING
 * leaves the plan → the removal guard → B-C1 on the one unpaid charge it replaces → saves. The
 * validation order is: read-only states, the dependency graph and an empty plan, the billing
 * identity, the prices, the BOOKING guard. After commit, outside any transaction, the provider
 * cancels the old invoice and creates the replacement (`ProviderChargeReissueService`); a provider
 * failure never fails the save (the creation retry and reconcile finish it). A trial save also
 * confirms the plan and issues the first invoice when none exists yet.
 */
@Injectable()
export class SavePlanUseCase {
  private readonly logger = new AppLogger(SavePlanUseCase.name);

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(FEATURE_PRICE_REPOSITORY) private readonly prices: IFeaturePriceRepository,
    @Inject(BILLING_BOOKING_PORT) private readonly booking: IBillingBookingPort,
    @Inject(BOOKABLE_UNTIL_LOCK_PORT) private readonly bookableUntilLock: BookableUntilLockPort,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly chargePlanner: PlanChangeChargePlanner,
    private readonly reissue: ProviderChargeReissueService,
    private readonly issuer: PeriodChargeIssuer,
  ) {}

  async execute(input: SavePlanUseCaseInput): Promise<SavePlanUseCaseResult> {
    const saved = await this.saveLocked(input);
    const paid = await this.afterCommit(input, saved);
    return this.respond(input.tenantId, paid);
  }

  // The saves stay inline in this callback (the `transactional-save` rule); every read and
  // decision is in `decide` and `apply`.
  private saveLocked(input: SavePlanUseCaseInput): Promise<SavedPlan> {
    return this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, input.tenantId);
      const decision = await this.decide(subscription, input);
      const change = await this.apply(subscription, decision, input);
      await mapSequentially(change.charges, (charge) => this.charges.save(charge));
      if (change.subscriptionChanged) await this.subscriptions.save(subscription);
      return change.saved;
    });
  }

  private async decide(
    subscription: Subscription,
    input: SavePlanUseCaseInput,
  ): Promise<PlanDecision> {
    const reason = subscription.planReadOnlyReason;
    if (reason !== null) throw new PlanChangeNotAllowedError(reason);
    const today = todayInTimezone(subscription.timezone.value, this.clock.now());
    const nextPeriodPaid = await readNextPeriodPaid(this.charges, subscription, today);
    // Validates the dependency graph and an empty plan, exactly as the preview does.
    const preview = subscription.previewSelection(input.items, nextPeriodPaid);
    const account = await this.accounts.findByTenantId(input.tenantId);
    if (!account?.hasBillableIdentity()) throw new BillingAddressRequiredError();
    const pricedOn = preview.effectiveFrom ?? CalendarDate.create(today);
    const newlyPicked = new Set(
      preview.changes.filter((c) => c.kind !== 'REMOVE').map((c) => c.featureKey),
    );
    const totalMinor = await quoteSelection(
      this.prices,
      subscription,
      input.items,
      newlyPicked,
      pricedOn,
    );
    if (this.removesBooking(subscription, input.items)) {
      await this.assertBookingRemovable(input.tenantId, pricedOn);
    }
    return {
      effectiveFrom: preview.effectiveFrom,
      totalMinor,
      recipientEmail: resolveBillingRecipientEmail(subscription.exempt, account),
    };
  }

  private removesBooking(subscription: Subscription, items: readonly SelectionEntry[]): boolean {
    const has = (list: readonly SelectionEntry[]): boolean =>
      list.some((entry) => entry.featureKey === 'BOOKING');
    return has(subscription.selection) && !has(items);
  }

  // B-U1 exclusive first, then the count: a booking is either committed before the lock is granted
  // (the guard counts it) or starts after this commit (it reads the cap), so there is no recount.
  private async assertBookingRemovable(
    tenantId: string,
    effectiveDate: CalendarDate,
  ): Promise<void> {
    await this.bookableUntilLock.lockCommitmentsExclusive(tenantId);
    const impact = await this.booking.getBookingFeatureRemovalImpact(tenantId, effectiveDate.value);
    if (impact.bookings > 0 || impact.recurringSchedules > 0) throw new FeatureInUseError(impact);
  }

  private async apply(
    subscription: Subscription,
    decision: PlanDecision,
    input: SavePlanUseCaseInput,
  ): Promise<LockedChange> {
    const now = this.clock.now();
    const from =
      decision.effectiveFrom === null
        ? now
        : localDateStartUTC(decision.effectiveFrom.value, subscription.timezone.value);
    const delta = subscription.applySelectionFrom(from, input.items, input.actorId);
    const selectionChanged = delta.added.length > 0 || delta.removed.length > 0;
    const confirming = subscription.planConfirmationRequired;
    if (confirming) subscription.confirmPlan(now);
    if (!selectionChanged && !confirming) {
      return { charges: [], subscriptionChanged: false, saved: NOTHING_SAVED };
    }
    subscription.recordPlanChanged({
      delta,
      effectiveFrom: decision.effectiveFrom === null ? null : from,
      newTotalMinor: decision.totalMinor,
      recipientEmail: decision.recipientEmail,
      correlationId: input.correlationId,
    });
    const plan = await this.planCharges(
      subscription,
      decision.effectiveFrom,
      selectionChanged,
      now,
    );
    return this.toLockedChange(subscription, plan);
  }

  private toLockedChange(
    subscription: Subscription,
    plan: { reissue: ChargeReissue | null; periodChargeExists: boolean },
  ): LockedChange {
    const { reissue } = plan;
    return {
      charges: reissue ? [reissue.cancelled, reissue.replacement] : [],
      subscriptionChanged: true,
      saved: {
        cancelChargeIds: reissue ? [reissue.cancelled.id] : [],
        replacementChargeId: reissue?.replacement.id ?? null,
        issueFirstInvoice:
          subscription.status === 'TRIALING' &&
          subscription.planConfirmedAt !== null &&
          !plan.periodChargeExists,
      },
    };
  }

  // A payment suspension re-issues its open recovery charge at the new amount, whatever its reason:
  // a `CANCELED` suspension has none until the manager's reactivate (M26-S20) issues one, and a save
  // racing it must price that charge from the plan that won (`recovery` answers `null` when none is
  // open); otherwise the next period's unpaid invoice.
  private async planCharges(
    subscription: Subscription,
    effectiveFrom: CalendarDate | null,
    selectionChanged: boolean,
    now: Date,
  ): Promise<{ reissue: ChargeReissue | null; periodChargeExists: boolean }> {
    if (effectiveFrom === null) {
      const reissue = selectionChanged
        ? await this.chargePlanner.recovery(subscription, now)
        : null;
      return { reissue, periodChargeExists: true };
    }
    return this.chargePlanner.nextPeriod(subscription, effectiveFrom);
  }

  private async afterCommit(input: SavePlanUseCaseInput, saved: SavedPlan): Promise<boolean> {
    const { tenantId, correlationId } = input;
    let paid = false;
    if (saved.cancelChargeIds.length > 0 || saved.replacementChargeId !== null) {
      const result = await this.reissue.execute({
        tenantId,
        cancelChargeIds: saved.cancelChargeIds,
        createChargeId: saved.replacementChargeId,
        correlationId,
      });
      paid = result.paid;
    }
    if (saved.issueFirstInvoice) {
      await this.issuer.execute({ tenantId, correlationId }).catch((err: unknown) => {
        this.logger.error(
          'billing_first_invoice_issue_failed: left for the issue job',
          err instanceof Error ? err.stack : String(err),
          { tenantId },
        );
      });
    }
    return paid;
  }

  // The answer is the committed state after the provider steps: a payment that won the race
  // already moved the dates (UC-136 A12), and `openCharge` already carries its payment link.
  private async respond(tenantId: string, paid: boolean): Promise<SavePlanUseCaseResult> {
    const now = this.clock.now();
    const fresh = await this.subscriptions.findFreshByTenantId(tenantId);
    if (fresh === null) throw new BillingTenantNotFoundError(tenantId);
    const today = todayInTimezone(fresh.timezone.value, now);
    const nextPeriodPaid = await readNextPeriodPaid(this.charges, fresh, today);
    const effectiveFrom = fresh.nextPeriodStart(nextPeriodPaid);
    const newTotalMinor = fresh.exempt
      ? 0
      : await quoteSelection(
          this.prices,
          fresh,
          fresh.selection,
          new Set(),
          pricingDate(fresh, nextPeriodPaid, today),
        );
    const open = await this.readOpenCharge(fresh, effectiveFrom);
    return {
      planConfirmedAt: fresh.planConfirmedAt?.toISOString() ?? null,
      effectiveFrom: effectiveFrom?.value ?? null,
      deferredBecauseNextInvoicePaid: (nextPeriodPaid || paid) && effectiveFrom !== null,
      newTotalMinor,
      openCharge: open === null ? null : this.toSaveCharge(open, now),
    };
  }

  private async readOpenCharge(
    subscription: Subscription,
    effectiveFrom: CalendarDate | null,
  ): Promise<Charge | null> {
    const charge =
      effectiveFrom === null
        ? await this.charges.findOpenRecoveryBySubscription(subscription.tenantId, subscription.id)
        : await this.charges.findFirstPeriodCharge(
            subscription.tenantId,
            subscription.id,
            effectiveFrom.value,
          );
    return charge?.open ? charge : null;
  }

  private toSaveCharge(
    charge: Charge,
    now: Date,
  ): NonNullable<SavePlanUseCaseResult['openCharge']> {
    const { id, amountMinor, status, hasPaymentLink } = toOpenCharge(charge, now);
    return { id, amountMinor, status, hasPaymentLink };
  }
}
