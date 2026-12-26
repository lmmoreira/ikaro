import { drainDomainEvents } from '../../../shared/infrastructure/outbox/drain-domain-events';
import type { IOutboxPublisher } from '../../../shared/ports/outbox-publisher.port';
import {
  DueChargeRef,
  OperatorChargeFact,
  OperatorChargeSummary,
  OverdueChargeRef,
  PaidChargeRef,
  PendingCreationRef,
  AmbiguousCreationRef,
  RecoveryChargeRef,
  IChargeRepository,
  ListChargesQuery,
} from '../../../contexts/billing/application/ports/charge-repository.port';
import type { BillingProvider } from '../../../contexts/billing/domain/billing-account.aggregate';
import { PROVIDER_CREATION_LEASE_MINUTES } from '../../../contexts/billing/domain/billing-constants';
import type { Charge } from '../../../contexts/billing/domain/charge.aggregate';
import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import { ChargeAlreadyExistsError } from '../../../contexts/billing/domain/errors/charge-already-exists.error';
import { RecoveryChargeAlreadyOpenError } from '../../../contexts/billing/domain/errors/recovery-charge-already-open.error';

interface Claim {
  attempts: number;
  lastAttemptAt: Date;
}

/**
 * The same observable behaviour as the TypeORM adapter for use-case specs: the two unique indexes
 * (a second period charge, a second open recovery charge) throw the same errors, and the creation
 * lease is tracked beside the aggregate. No row lock and no `version` check: concurrency is proved
 * against the real adapter in the integration specs.
 */
export class InMemoryChargeRepository implements IChargeRepository {
  readonly saved: Charge[] = [];

  constructor(private readonly outboxPublisher: IOutboxPublisher = { publish: async () => {} }) {}

  private readonly claims = new Map<string, Claim>();

  /** The attempts the claim has counted for a charge (the aggregate never changes them). */
  claimedAttempts(chargeId: string): number {
    const charge = this.saved.find((c) => c.id === chargeId);
    return (charge && this.leaseOf(charge)?.attempts) || 0;
  }

  async findById(tenantId: string, id: string): Promise<Charge | null> {
    return this.saved.find((c) => c.tenantId === tenantId && c.id === id) ?? null;
  }

  async findByIdForUpdate(tenantId: string, id: string): Promise<Charge | null> {
    return this.findById(tenantId, id);
  }

  // No real row lock here, but the same contract: the tenant's charges among the ids, in id order.
  async findByIdsForUpdate(tenantId: string, ids: readonly string[]): Promise<Charge[]> {
    return this.saved
      .filter((c) => c.tenantId === tenantId && ids.includes(c.id))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  async findByProviderChargeId(
    tenantId: string,
    provider: BillingProvider,
    providerChargeId: string,
  ): Promise<Charge | null> {
    return (
      this.saved.find(
        (c) =>
          c.tenantId === tenantId &&
          c.provider === provider &&
          c.providerChargeId === providerChargeId,
      ) ?? null
    );
  }

  async findOpenByTenant(tenantId: string): Promise<Charge[]> {
    return this.saved
      .filter((c) => c.tenantId === tenantId && c.open)
      .sort((a, b) => a.dueDate.value.localeCompare(b.dueDate.value) || a.id.localeCompare(b.id));
  }

  // The same three branches as `typeorm-charge.purge-queries.ts`, by id after the cursor.
  async listPurgeUnresolvedByTenant(
    tenantId: string,
    afterId: string | null,
    limit: number,
  ): Promise<Charge[]> {
    return this.saved
      .filter((c) => c.tenantId === tenantId && (afterId === null || c.id > afterId))
      .filter((c) => c.open || c.providerCancelPending || isAttemptedAmbiguous(c))
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, limit);
  }

  async hasUnresolvedProviderCancel(
    tenantId: string,
    subscriptionId: string,
    kind: 'PERIOD' | 'RECOVERY',
    periodStart: string | null,
    excludeChargeId: string,
    inFlightSince: Date,
  ): Promise<boolean> {
    return this.saved.some((c) => {
      const predecessor =
        c.tenantId === tenantId &&
        c.subscriptionId === subscriptionId &&
        c.kind === kind &&
        c.id !== excludeChargeId &&
        c.status === 'CANCELED' &&
        (kind === 'RECOVERY' || (c.periodStart?.value ?? null) === periodStart);
      if (!predecessor) return false;
      const lastAttempt = this.leaseOf(c)?.lastAttemptAt ?? null;
      const creationInFlight =
        c.providerChargeId === null &&
        c.providerCreationStatus === 'PENDING' &&
        lastAttempt !== null &&
        lastAttempt.getTime() >= inFlightSince.getTime();
      return c.providerCancelPending || creationInFlight;
    });
  }

  async findOpenRecoveryBySubscription(
    tenantId: string,
    subscriptionId: string,
  ): Promise<Charge | null> {
    return (
      this.saved.find(
        (c) =>
          c.tenantId === tenantId &&
          c.subscriptionId === subscriptionId &&
          c.kind === 'RECOVERY' &&
          c.open,
      ) ?? null
    );
  }

  // The latest period end among the subscription's paid `PERIOD` charges, like the production query.
  async findLatestPaidPeriodEnd(
    tenantId: string,
    subscriptionId: string,
    periodStartOnOrAfter: CalendarDate | null,
  ): Promise<CalendarDate | null> {
    const ends = this.saved
      .filter(
        (c) =>
          c.tenantId === tenantId &&
          c.subscriptionId === subscriptionId &&
          c.kind === 'PERIOD' &&
          c.status === 'PAID' &&
          c.periodEnd !== null &&
          (periodStartOnOrAfter === null ||
            (c.periodStart !== null && c.periodStart.value >= periodStartOnOrAfter.value)),
      )
      .map((c) => c.periodEnd!.value)
      .sort((a, b) => a.localeCompare(b));
    const latest = ends.at(-1);
    return latest === undefined ? null : CalendarDate.reconstitute(latest);
  }

  // The earliest period start of the current trial that is not cancelled, like the production query.
  async findFirstPeriodCharge(
    tenantId: string,
    subscriptionId: string,
    periodStartOnOrAfter: string,
  ): Promise<Charge | null> {
    return (
      this.saved
        .filter(
          (c) =>
            c.tenantId === tenantId &&
            c.subscriptionId === subscriptionId &&
            c.kind === 'PERIOD' &&
            c.status !== 'CANCELED' &&
            c.periodStart !== null &&
            c.periodStart.value >= periodStartOnOrAfter,
        )
        .sort((a, b) => a.periodStart!.value.localeCompare(b.periodStart!.value))[0] ?? null
    );
  }

  async listByTenantPage(
    tenantId: string,
    query: ListChargesQuery,
  ): Promise<{ items: Charge[]; total: number }> {
    const all = this.saved
      .filter((c) => c.tenantId === tenantId)
      .sort((a, b) => b.dueDate.value.localeCompare(a.dueDate.value) || b.id.localeCompare(a.id));
    return { items: all.slice(query.offset, query.offset + query.limit), total: all.length };
  }

  // The same three facts and ordering as the TypeORM adapter's single statement, for the page's tenants only.
  async summarizeForOperator(tenantIds: readonly string[]): Promise<OperatorChargeSummary[]> {
    const fact = (charge: Charge): OperatorChargeFact => ({
      id: charge.id,
      kind: charge.kind,
      status: charge.status,
      amountMinor: charge.amount.amountMinor,
      currency: charge.amount.currency,
      dueDate: charge.dueDate.value,
    });
    const newestFirst = (a: Charge, b: Charge) =>
      b.dueDate.value.localeCompare(a.dueDate.value) || b.id.localeCompare(a.id);
    return tenantIds.flatMap((tenantId) => {
      const own = this.saved.filter((c) => c.tenantId === tenantId).sort(newestFirst);
      if (own.length === 0) return [];
      const last = own.find((c) => c.status !== 'CANCELED');
      const overdue = [...own].reverse().find((c) => c.status === 'OVERDUE');
      const recovery = own.find((c) => c.kind === 'RECOVERY' && c.open);
      return [
        {
          tenantId,
          lastCharge: last ? fact(last) : null,
          oldestOverdueDueDate: overdue?.dueDate.value ?? null,
          openRecovery: recovery ? fact(recovery) : null,
          providerCancellationPending: own.some((c) => c.providerCancelPending),
        },
      ];
    });
  }

  async save(charge: Charge): Promise<void> {
    if (!this.saved.includes(charge)) {
      this.assertUnique(charge);
      this.saved.push(charge);
    }
    await drainDomainEvents(charge, this.outboxPublisher);
  }

  async findByIdForJob(id: string): Promise<Charge | null> {
    return this.saved.find((c) => c.id === id) ?? null;
  }

  async claimForProviderCreation(tenantId: string, chargeId: string, now: Date): Promise<boolean> {
    const charge = await this.findById(tenantId, chargeId);
    if (!charge?.open || !this.awaitingCreation(charge)) return false;
    const claim = this.leaseOf(charge);
    if (claim && !this.leaseFree(claim, now)) return false;
    this.claims.set(chargeId, { attempts: (claim?.attempts ?? 0) + 1, lastAttemptAt: now });
    return true;
  }

  // Least recently attempted first (never attempted first), id breaking ties, one page after the
  // given row: the production order.
  async listPendingCreationForJob(
    now: Date,
    limit: number,
    after?: PendingCreationRef,
  ): Promise<PendingCreationRef[]> {
    // Never-attempted charges (prefix 0) sort before the attempted ones (prefix 1).
    const key = (ref: PendingCreationRef): string => {
      const attempt = ref.lastAttemptAt === null ? '0' : `1${ref.lastAttemptAt.toISOString()}`;
      return `${attempt}|${ref.id}`;
    };
    return this.jobCandidates()
      .filter((c) => {
        const claim = this.leaseOf(c);
        return c.open && this.awaitingCreation(c) && (!claim || this.leaseFree(claim, now));
      })
      .map((c) => ({
        tenantId: c.tenantId,
        id: c.id,
        lastAttemptAt: this.leaseOf(c)?.lastAttemptAt ?? null,
      }))
      .filter((ref) => after === undefined || key(ref) > key(after))
      .sort((a, b) => key(a).localeCompare(key(b)))
      .slice(0, limit);
  }

  // `PENDING` charges with a payment link due on or before the date, in the production order
  // (due date, then id), one page after the given row.
  async listOverdueCandidatesForJob(
    dueOnOrBefore: string,
    limit: number,
    after?: OverdueChargeRef,
  ): Promise<OverdueChargeRef[]> {
    const key = (ref: OverdueChargeRef): string => `${ref.dueDate}|${ref.id}`;
    return this.jobCandidates()
      .filter(
        (c) =>
          c.status === 'PENDING' &&
          c.providerCreationStatus === 'READY' &&
          c.dueDate.value <= dueOnOrBefore,
      )
      .map((c) => ({ tenantId: c.tenantId, id: c.id, dueDate: c.dueDate.value }))
      .filter((ref) => after === undefined || key(ref) > key(after))
      .sort((a, b) => key(a).localeCompare(key(b)))
      .slice(0, limit);
  }

  async listOpenDueForJob(
    dueOnOrBefore: string,
    limit: number,
    after?: DueChargeRef,
  ): Promise<DueChargeRef[]> {
    return this.dueRefs(
      this.jobCandidates().filter((c) => c.open && c.dueDate.value <= dueOnOrBefore),
      limit,
      after,
    );
  }

  async listOpenDueBetweenForJob(
    fromDate: string,
    toDate: string,
    limit: number,
    after?: DueChargeRef,
  ): Promise<DueChargeRef[]> {
    return this.dueRefs(
      this.jobCandidates().filter(
        (c) => c.open && c.dueDate.value >= fromDate && c.dueDate.value <= toDate,
      ),
      limit,
      after,
    );
  }

  async listOpenForJob(limit: number, after?: DueChargeRef): Promise<DueChargeRef[]> {
    return this.dueRefs(
      this.jobCandidates().filter((c) => c.open),
      limit,
      after,
    );
  }

  // The unique index's order: the subscription's tenant, then the subscription.
  async listOpenRecoveryForJob(
    limit: number,
    after?: RecoveryChargeRef,
  ): Promise<RecoveryChargeRef[]> {
    const key = (ref: RecoveryChargeRef): string => `${ref.tenantId}|${ref.subscriptionId}`;
    return this.jobCandidates()
      .filter((c) => c.kind === 'RECOVERY' && c.open)
      .map((c) => ({ tenantId: c.tenantId, id: c.id, subscriptionId: c.subscriptionId }))
      .filter((ref) => after === undefined || key(ref) > key(after))
      .sort((a, b) => key(a).localeCompare(key(b)))
      .slice(0, limit);
  }

  // The charge store knows no subscriptions: a spec says which ones are trials, by setting
  // `trialEnds` (`${tenantId}|${subscriptionId}` to the trial's end), as the real query joins them.
  readonly trialEnds = new Map<string, Date>();

  async listOpenTrialChargesForJob(
    trialEndsOnOrBefore: Date,
    limit: number,
    after?: DueChargeRef,
  ): Promise<DueChargeRef[]> {
    return this.dueRefs(
      this.jobCandidates().filter((c) => {
        const endsAt = this.trialEnds.get(`${c.tenantId}|${c.subscriptionId}`);
        return c.open && endsAt !== undefined && endsAt <= trialEndsOnOrBefore;
      }),
      limit,
      after,
    );
  }

  async listRecentlyPaidForJob(
    paidSince: Date,
    limit: number,
    after?: PaidChargeRef,
  ): Promise<PaidChargeRef[]> {
    const key = (ref: PaidChargeRef): string => `${ref.paidAt.toISOString()}|${ref.id}`;
    return this.jobCandidates()
      .filter((c) => c.status === 'PAID' && c.paidAt !== null && c.paidAt >= paidSince)
      .map((c) => ({ tenantId: c.tenantId, id: c.id, paidAt: c.paidAt as Date }))
      .filter((ref) => after === undefined || key(ref) > key(after))
      .sort((a, b) => key(a).localeCompare(key(b)))
      .slice(0, limit);
  }

  // Cancelled charges whose creation never completed, attempted before the cutoff, in the index's
  // order (last attempt, then id), one page after the given row.
  async listAmbiguousCreationForJob(
    attemptedBefore: Date,
    limit: number,
    after?: AmbiguousCreationRef,
  ): Promise<AmbiguousCreationRef[]> {
    const key = (ref: AmbiguousCreationRef): string =>
      `${ref.lastAttemptAt.toISOString()}|${ref.id}`;
    return this.jobCandidates()
      .filter((c) => c.status === 'CANCELED' && this.awaitingCreation(c))
      .flatMap((c) => {
        const lastAttemptAt = this.leaseOf(c)?.lastAttemptAt ?? null;
        return lastAttemptAt !== null && lastAttemptAt.getTime() < attemptedBefore.getTime()
          ? [{ tenantId: c.tenantId, id: c.id, lastAttemptAt }]
          : [];
      })
      .filter((ref) => after === undefined || key(ref) > key(after))
      .sort((a, b) => key(a).localeCompare(key(b)))
      .slice(0, limit);
  }

  async listProviderCancelPendingForJob(
    limit: number,
    after?: DueChargeRef,
  ): Promise<DueChargeRef[]> {
    return this.dueRefs(
      this.jobCandidates().filter((c) => c.providerCancelPending),
      limit,
      after,
    );
  }

  // The charge store knows no subscriptions: a spec says which tenants have a purge requested, as
  // the production selectors exclude them through the subscription row (M27-S03b).
  readonly purgeRequestedTenants = new Set<string>();

  private jobCandidates(): Charge[] {
    return this.saved.filter((c) => !this.purgeRequestedTenants.has(c.tenantId));
  }

  private awaitingCreation(charge: Charge): boolean {
    return charge.providerCreationStatus === 'PENDING' && charge.providerChargeId === null;
  }

  // The lease state: what the repository's claims recorded, else what the charge was loaded with
  // (a charge never attempted has no lease at all).
  private leaseOf(charge: Charge): Claim | null {
    const claim = this.claims.get(charge.id);
    if (claim) return claim;
    return charge.providerCreationLastAttemptAt
      ? {
          attempts: charge.providerCreationAttempts,
          lastAttemptAt: charge.providerCreationLastAttemptAt,
        }
      : null;
  }

  private leaseFree(claim: Claim, now: Date): boolean {
    return claim.lastAttemptAt.getTime() < now.getTime() - PROVIDER_CREATION_LEASE_MINUTES * 60_000;
  }

  private dueRefs(charges: Charge[], limit: number, after?: DueChargeRef): DueChargeRef[] {
    const key = (ref: DueChargeRef): string => `${ref.dueDate}|${ref.id}`;
    return charges
      .map((c) => ({ tenantId: c.tenantId, id: c.id, dueDate: c.dueDate.value }))
      .filter((ref) => after === undefined || key(ref) > key(after))
      .sort((a, b) => key(a).localeCompare(key(b)))
      .slice(0, limit);
  }

  // `UQ_billing_charges_period` ignores a cancelled charge; `UQ_billing_charges_open_recovery`
  // looks at open recovery charges only.
  private assertUnique(charge: Charge): void {
    if (
      charge.kind === 'PERIOD' &&
      charge.status !== 'CANCELED' &&
      this.saved.some(
        (c) =>
          c.tenantId === charge.tenantId &&
          c.subscriptionId === charge.subscriptionId &&
          c.kind === 'PERIOD' &&
          c.status !== 'CANCELED' &&
          c.periodStart?.value === charge.periodStart?.value,
      )
    ) {
      throw new ChargeAlreadyExistsError();
    }
    if (
      charge.kind === 'RECOVERY' &&
      charge.open &&
      this.saved.some(
        (c) =>
          c.tenantId === charge.tenantId &&
          c.subscriptionId === charge.subscriptionId &&
          c.kind === 'RECOVERY' &&
          c.open,
      )
    ) {
      throw new RecoveryChargeAlreadyOpenError();
    }
  }
}

// A cancelled charge whose provider creation was in flight and never answered, with an attempt recorded.
function isAttemptedAmbiguous(charge: Charge): boolean {
  return (
    charge.status === 'CANCELED' &&
    charge.providerCreationStatus === 'PENDING' &&
    charge.providerChargeId === null &&
    charge.providerCreationLastAttemptAt !== null
  );
}
