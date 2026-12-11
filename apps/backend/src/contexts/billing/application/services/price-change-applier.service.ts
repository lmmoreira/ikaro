import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  DOMAIN_EVENT_PUBLISHER,
  IDomainEventPublisher,
} from '../../../../shared/ports/domain-event-publisher.port';
import type { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import type { CountryCode } from '../../../../shared/value-objects/country-code.vo';
import { BILLING_JOB_PAGE_SIZE } from '../../domain/billing-constants';
import type { FeaturePrice } from '../../domain/feature-price.aggregate';
import type { PriceChangeQuote } from '../../domain/subscription-price-change';
import type { Subscription } from '../../domain/subscription.aggregate';
import { readNextPeriodPaid } from '../helpers/plan-timing.helper';
import type { PricedChange } from '../helpers/price-adjustment.helper';
import {
  BILLING_ACCOUNT_REPOSITORY,
  IBillingAccountRepository,
} from '../ports/billing-account-repository.port';
import { mapSequentially } from '../../../../shared/utils/sequential';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';

/** The dry run shows this many tenants' totals: enough to see the effect, never a list of customers. */
export const PRICE_CHANGE_SAMPLE_SIZE = 5;

export interface PriceChangeContext {
  readonly countryCode: CountryCode;
  readonly effectiveFrom: CalendarDate;
  /** The country's own calendar day (its default timezone), not the server's. */
  readonly today: CalendarDate;
  readonly correlationId: string;
}

export interface PriceChangeBatch extends PriceChangeContext {
  /** Shared by the versions of one percentage run; `null` for the exact route's single version. */
  readonly batchId: string | null;
  readonly operator: string;
  readonly reason: string;
  /** The apply instant: `announced_at` of every version and the supersession time. */
  readonly now: Date;
}

export interface TenantTotalsSample {
  tenantId: string;
  oldTotalMinor: number;
  newTotalMinor: number;
}

export interface PriceChangeImpact {
  affectedTenants: number;
  sampleTenantTotals: TenantTotalsSample[];
}

/**
 * The part of an operator price change that UC-112's adjust and schedule routes share (so the two
 * can never drift apart on it): turning planned changes into dated versions on the locked
 * aggregates, and telling every affected tenant. The use cases own the transaction, the lock, the
 * notice rule and every `save()`; this service never opens a transaction and never saves.
 *
 * A tenant is affected when its non-exempt `TRIALING` / `ACTIVE` / `PAST_DUE` subscription holds an
 * open-ended item for a changed price (`ISubscriptionRepository.listAffectedByPriceChange`). Each
 * one gets its own `SubscriptionPriceChangeAnnounced`, raised by `Subscription.announcePriceChange`
 * and sent to the outbox with one multi-row insert per page, in the caller's transaction and
 * without inline dispatch: the sweep delivers.
 */
@Injectable()
export class PriceChangeApplierService {
  private readonly logger = new AppLogger(PriceChangeApplierService.name);

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(DOMAIN_EVENT_PUBLISHER) private readonly eventPublisher: IDomainEventPublisher,
  ) {}

  /**
   * Schedules each change as a dated version on its aggregate (superseding the pending ones it
   * replaces) and returns the prices to save with the id of each new version. `announced_at` is set
   * here, to the apply instant, whether or not any tenant is affected: the public `upcoming` price
   * reads it.
   */
  scheduleVersions(
    changes: readonly PricedChange[],
    batch: PriceChangeBatch,
  ): { price: FeaturePrice; versionId: string }[] {
    return changes.map(({ price, newAmount }) => {
      const versionId = uuidv7();
      price.scheduleVersion(
        {
          id: versionId,
          amount: newAmount,
          effectiveFrom: batch.effectiveFrom,
          announcedAt: batch.now,
          createdBy: batch.operator,
          reason: batch.reason,
          batchId: batch.batchId,
        },
        batch.today,
        batch.now,
      );
      return { price, versionId };
    });
  }

  /** The dry run: how many tenants a change reaches and what a sample of them would pay. Saves nothing. */
  async impactOf(
    context: PriceChangeContext,
    changes: readonly PricedChange[],
    countryPrices: readonly FeaturePrice[],
  ): Promise<PriceChangeImpact> {
    const impact: PriceChangeImpact = { affectedTenants: 0, sampleTenantTotals: [] };
    const quotes = this.quotesFor(context, changes, countryPrices);
    await this.forEachAffectedPage(context, changes, async (page) => {
      const paid = await mapSequentially(page, (s) => this.nextPeriodPaid(s, context));
      for (const [index, subscription] of page.entries()) {
        const preview = subscription.previewPriceChange({
          effectiveFrom: context.effectiveFrom,
          quotes,
          nextPeriodPaid: paid[index]!,
        });
        if (preview === null) continue;
        impact.affectedTenants++;
        if (impact.sampleTenantTotals.length < PRICE_CHANGE_SAMPLE_SIZE) {
          impact.sampleTenantTotals.push({
            tenantId: subscription.tenantId,
            oldTotalMinor: preview.oldMonthlyTotalMinor,
            newTotalMinor: preview.newMonthlyTotalMinor,
          });
        }
      }
    });
    return impact;
  }

  /**
   * Announces the change to every affected tenant. Must run inside the caller's transaction (the
   * outbox insert refuses to run outside one) so the versions and the events commit together or not
   * at all. Returns the number of tenants told.
   */
  async announce(
    batch: PriceChangeBatch,
    changes: readonly PricedChange[],
    countryPrices: readonly FeaturePrice[],
  ): Promise<number> {
    const quotes = this.quotesFor(batch, changes, countryPrices);
    let announced = 0;
    await this.forEachAffectedPage(batch, changes, async (page, emails) => {
      const told: Subscription[] = [];
      const paid = await mapSequentially(page, (s) => this.nextPeriodPaid(s, batch));
      for (const [index, subscription] of page.entries()) {
        const raised = subscription.announcePriceChange({
          effectiveFrom: batch.effectiveFrom,
          quotes,
          nextPeriodPaid: paid[index]!,
          batchId: batch.batchId,
          recipientEmail: emails.get(subscription.tenantId) ?? null,
          correlationId: batch.correlationId,
        });
        if (raised) told.push(subscription);
      }
      await this.eventPublisher.publishPendingMany(told);
      announced += told.length;
    });
    this.logger.log('billing_price_change_announced', {
      batchId: batch.batchId,
      countryCode: batch.countryCode.value,
      prices: changes.length,
      affectedTenants: announced,
      correlationId: batch.correlationId,
    });
    return announced;
  }

  // Keyset pages by tenant id until one comes back short. A plain loop that stops on the first
  // failure on purpose: an apply that skipped a failed page would commit versions whose tenants were
  // never told, so any error aborts and the caller's transaction rolls back.
  private async forEachAffectedPage(
    context: PriceChangeContext,
    changes: readonly PricedChange[],
    handle: (page: Subscription[], emails: Map<string, string>) => Promise<void>,
  ): Promise<void> {
    const keys = changes.map(({ price }) => ({ featureKey: price.featureKey, tier: price.tier }));
    let afterTenantId: string | undefined;
    for (;;) {
      const page = await this.subscriptions.listAffectedByPriceChange({
        countryCode: context.countryCode.value,
        keys,
        afterTenantId,
        limit: BILLING_JOB_PAGE_SIZE,
      });
      if (page.length === 0) return;
      const emails = await this.accounts.findBillingEmailsByTenantIds(
        page.map((subscription) => subscription.tenantId),
      );
      await handle(page, emails);
      if (page.length < BILLING_JOB_PAGE_SIZE) return;
      afterTenantId = page.at(-1)!.tenantId;
    }
  }

  // The paid-ahead fact is read for the one case it changes the answer (a trial whose first invoice
  // starts on or after the change); every other tenant costs no charge read.
  private async nextPeriodPaid(
    subscription: Subscription,
    context: PriceChangeContext,
  ): Promise<boolean> {
    if (!subscription.needsNextPeriodPaidForPriceChange(context.effectiveFrom)) return false;
    return readNextPeriodPaid(this.charges, subscription, context.today.value);
  }

  // Every price of the country as a quote: a changed one before and after, any other at the amount
  // in force on the effective date (old = new), so a tenant's totals count its unchanged features
  // and only the batch's prices are reported as changes.
  private quotesFor(
    context: PriceChangeContext,
    changes: readonly PricedChange[],
    countryPrices: readonly FeaturePrice[],
  ): PriceChangeQuote[] {
    const changed = new Map(changes.map((change) => [change.price.id, change]));
    const quotes: PriceChangeQuote[] = [];
    for (const price of countryPrices) {
      const change = changed.get(price.id);
      if (change) {
        quotes.push({
          featureKey: price.featureKey,
          tier: price.tier,
          oldAmountMinor: change.oldAmount.amountMinor,
          newAmountMinor: change.newAmount.amountMinor,
        });
        continue;
      }
      const current =
        price.versionInForceAt(context.effectiveFrom) ?? price.versionInForceAt(context.today);
      if (current === null) continue;
      quotes.push({
        featureKey: price.featureKey,
        tier: price.tier,
        oldAmountMinor: current.amount.amountMinor,
        newAmountMinor: current.amount.amountMinor,
      });
    }
    return quotes;
  }
}
