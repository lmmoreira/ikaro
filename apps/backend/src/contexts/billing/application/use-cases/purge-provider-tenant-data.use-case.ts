import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import { ISleeper, SLEEPER } from '../../../../shared/ports/sleeper.port';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { TenantPurgeWorkService } from '../../../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkFinal,
  TenantPurgeWorkSession,
} from '../../../../shared/purge/tenant-purge-work.types';
import {
  PURGE_PROVIDER_UNVERIFIED_ID_CAP,
  PURGE_PROVIDER_CHARGE_RESERVE_MS,
  PURGE_PROVIDER_OUTAGE_STREAK,
  PURGE_PROVIDER_PAGE_SIZE,
  PURGE_PROVIDER_WARNING_ID_CAP,
} from '../../domain/billing-constants';
import {
  attemptsLeft,
  newCheckpoint,
  parseCheckpoint,
  type PurgeProviderCheckpoint,
  retryDelayMs,
  withUnverifiedPayment,
} from '../../domain/purge-provider-checkpoint';
import type { Charge } from '../../domain/charge.aggregate';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import { PurgeProviderChargeSettler } from '../services/purge-provider-charge-settler.service';

export interface PurgeProviderTenantDataUseCaseInput {
  tenantId: string;
  purgeJobId: string;
  correlationId: string;
  reason: PurgeReason;
}

export type PurgeProviderTenantDataUseCaseResult = ExecuteTenantPurgeWorkResult;

/** The tenant's charges still unresolved at the provider: the exact total and the first ids. */
interface UnresolvedSet {
  total: number;
  ids: string[];
}

/**
 * The PROVIDER step of a tenant purge (UC-132 A3, M27-S11): cancels every open charge of the tenant
 * at the payment provider and keeps the provider customer, the paid payments and the NFS-e (fiscal
 * retention; nothing is deleted). Runs through the kit like the other participants. The unresolved
 * set (open charges, flagged cancels, ambiguous creations) is re-read from the database on every
 * pass: a charge is resolved only when its persisted state says so, never by a call's label.
 *
 * Retries are complete passes (`PURGE_PROVIDER_MAX_ATTEMPTS`) with an in-process backoff of 2, 4,
 * 8, 16 s; the pass counter, the page cursor and the wait live in the work row's checkpoint
 * (`PurgeProviderCheckpoint`), so a continuation, a crash or a duplicate delivery never resets the
 * budget and never starts a pass over. After the last pass anything still unresolved is a
 * **warning**, not a failure: a stuck provider never holds the erasure (decision 18). Every
 * provider call and every wait runs outside a transaction. The counts are assigned once, at the end:
 * `found` and `paid` come from the checkpoint (`paid` is the payments this step recorded; a payment a
 * webhook recorded meanwhile logs `billing_payment_during_purge` and counts as resolved), `unresolved`
 * is re-read from the database and `cancelled` is what remains. The charge being settled is
 * marked in the checkpoint before its attempt, so a resume that finds it `PAID` counts the payment
 * a crash would otherwise have lost.
 */
@Injectable()
export class PurgeProviderTenantDataUseCase {
  static readonly CONSUMER_NAME = 'purge-tenant-provider';

  private readonly logger = new AppLogger(PurgeProviderTenantDataUseCase.name);

  constructor(
    private readonly work: TenantPurgeWorkService,
    private readonly settler: PurgeProviderChargeSettler,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(CLOCK) private readonly clock: IClock,
    @Inject(SLEEPER) private readonly sleeper: ISleeper,
  ) {}

  execute(
    input: PurgeProviderTenantDataUseCaseInput,
  ): Promise<PurgeProviderTenantDataUseCaseResult> {
    return this.work.execute({
      tenantId: input.tenantId,
      jobId: input.purgeJobId,
      participant: 'PROVIDER',
      correlationId: input.correlationId,
      phase: { kind: 'REQUESTED', reason: input.reason },
      work: (session) => this.run(input, session),
    });
  }

  private async run(
    input: PurgeProviderTenantDataUseCaseInput,
    session: TenantPurgeWorkSession,
  ): Promise<TenantPurgeWorkFinal> {
    let state = await this.start(input, session);
    // No adapter serves the profile: no provider call can succeed, so no retry is made. The open
    // charges are still cancelled locally, so nobody can pay them meanwhile.
    const hasAdapter = await this.settler.hasAdapter(input.tenantId);
    if (!hasAdapter) await this.settler.cancelOpenLocally(input.tenantId);
    const delivery = { attempted: 0 };
    while (hasAdapter && attemptsLeft(state)) {
      await this.waitUntilEligible(state, session);
      const pass = await this.runPass(input, session, state, delivery);
      state = pass.state;
      // The pass counter and its backoff are durable before the wait, so a replacement keeps the pacing.
      await session.saveCheckpoint({ ...state });
      if (pass.empty) break;
    }
    return this.complete(input, session, state);
  }

  // The first delivery stores the start; a later one resolves the charge a crash left in flight.
  private async start(
    input: PurgeProviderTenantDataUseCaseInput,
    session: TenantPurgeWorkSession,
  ): Promise<PurgeProviderCheckpoint> {
    const stored = parseCheckpoint(session.checkpoint);
    if (stored === null) {
      const found = (await this.readUnresolved(input.tenantId)).total;
      const created = newCheckpoint(this.clock.now(), found);
      await session.saveCheckpoint({ ...created });
      return created;
    }
    if (stored.inFlightId === null) return stored;
    const charge = await this.charges.findById(input.tenantId, stored.inFlightId);
    const resolved = {
      ...stored,
      inFlightId: null,
      paid: stored.paid + (charge?.status === 'PAID' ? 1 : 0),
    };
    await session.saveCheckpoint({ ...resolved });
    return resolved;
  }

  // The backoff after a complete pass. A wait longer than the delivery has left ends it with a
  // continuation; the next delivery starts with a fresh budget, far above the longest wait.
  private async waitUntilEligible(
    state: PurgeProviderCheckpoint,
    session: TenantPurgeWorkSession,
  ): Promise<void> {
    if (state.notBefore === null) return;
    const waitMs = new Date(state.notBefore).getTime() - this.clock.now().getTime();
    if (waitMs <= 0) return;
    if (waitMs > session.remainingMs()) session.continueWith({ ...state });
    await this.sleeper.wait(waitMs);
    await session.renewLease();
  }

  private async runPass(
    input: PurgeProviderTenantDataUseCaseInput,
    session: TenantPurgeWorkSession,
    start: PurgeProviderCheckpoint,
    delivery: { attempted: number },
  ): Promise<{ state: PurgeProviderCheckpoint; empty: boolean }> {
    let state = start;
    await this.settler.cancelOpenLocally(input.tenantId);
    let outageStreak = 0;
    for (;;) {
      const page = await this.charges.listPurgeUnresolvedByTenant(
        input.tenantId,
        state.afterId,
        PURGE_PROVIDER_PAGE_SIZE,
      );
      if (page.length === 0) break;
      for (const charge of page) {
        // At least one charge per delivery, so a continuation always makes progress.
        if (delivery.attempted > 0 && session.remainingMs() < PURGE_PROVIDER_CHARGE_RESERVE_MS) {
          session.continueWith({ ...state });
        }
        const step = await this.attempt(input, session, state, charge);
        delivery.attempted += 1;
        state = step.state;
        outageStreak = step.providerDown ? outageStreak + 1 : 0;
        if (outageStreak >= PURGE_PROVIDER_OUTAGE_STREAK) {
          return this.endPass(input.tenantId, state, false);
        }
      }
    }
    return this.endPass(input.tenantId, state, state.afterId === null);
  }

  // One charge: marked in flight before the call and cleared with the cursor and the payment count
  // after it, each in its own checkpoint save.
  private async attempt(
    input: PurgeProviderTenantDataUseCaseInput,
    session: TenantPurgeWorkSession,
    state: PurgeProviderCheckpoint,
    charge: Charge,
  ): Promise<{ state: PurgeProviderCheckpoint; providerDown: boolean }> {
    await session.saveCheckpoint({ ...state, inFlightId: charge.id });
    const result = await this.settler.settle(charge, input.correlationId);
    let next: PurgeProviderCheckpoint = {
      ...state,
      afterId: charge.id,
      inFlightId: null,
      paid: state.paid + (result.paid ? 1 : 0),
    };
    if (result.paymentUnverified) next = this.recordUnverified(input, next, charge.id);
    await session.saveCheckpoint({ ...next });
    return { state: next, providerDown: result.providerDown };
  }

  // A complete pass: the counter rises only here. An empty first page means nothing is left.
  private async endPass(
    tenantId: string,
    state: PurgeProviderCheckpoint,
    empty: boolean,
  ): Promise<{ state: PurgeProviderCheckpoint; empty: boolean }> {
    if (empty) return { state: state, empty };
    // Nothing unresolved is left (every charge settled): no attempt is spent and nothing is waited for.
    if ((await this.charges.listPurgeUnresolvedByTenant(tenantId, null, 1)).length === 0) {
      return {
        state: { ...state, afterId: null, notBefore: null },
        empty: true,
      };
    }
    const completedPasses = state.completedPasses + 1;
    const notBefore = attemptsLeft({ ...state, completedPasses })
      ? new Date(this.clock.now().getTime() + retryDelayMs(completedPasses)).toISOString()
      : null;
    return {
      state: { ...state, completedPasses, afterId: null, notBefore },
      empty,
    };
  }

  private recordUnverified(
    input: PurgeProviderTenantDataUseCaseInput,
    state: PurgeProviderCheckpoint,
    chargeId: string,
  ): PurgeProviderCheckpoint {
    // One line per charge, not one per pass: only a charge not yet tracked is new.
    const next = withUnverifiedPayment(state, chargeId);
    if (next.paymentUnverifiedIds.length > state.paymentUnverifiedIds.length) {
      this.logger.warn(
        'billing_purge_payment_unverified: reconcile by hand before any cancel or refund',
        {
          tenantId: input.tenantId,
          purgeJobId: input.purgeJobId,
          chargeId,
        },
      );
    }
    return next;
  }

  private async complete(
    input: PurgeProviderTenantDataUseCaseInput,
    session: TenantPurgeWorkSession,
    state: PurgeProviderCheckpoint,
  ): Promise<TenantPurgeWorkFinal> {
    const unresolved = await this.readUnresolved(input.tenantId);
    const paid = state.paid;
    const cancelled = Math.max(0, state.found - unresolved.total - paid);
    await session.setCount('found', state.found);
    await session.setCount('cancelled', cancelled);
    await session.setCount('paid', paid);
    await session.setCount('unresolved', unresolved.total);
    if (unresolved.total === 0) return {};
    this.logger.warn('billing_purge_provider_incomplete', {
      event: 'billing_purge_provider_incomplete',
      tenantId: input.tenantId,
      purgeJobId: input.purgeJobId,
      found: state.found,
      cancelled,
      paid,
      unresolved: unresolved.total,
    });
    return {
      metadata: {
        warning: 'OPEN_CHARGES_NOT_CANCELLED',
        chargeIds: unresolved.ids,
        totalUnresolved: unresolved.total,
        paymentUnverifiedIds: state.paymentUnverifiedIds.slice(0, PURGE_PROVIDER_UNVERIFIED_ID_CAP),
        totalPaymentUnverified: state.paymentUnverifiedIds.length,
        ...(state.paymentUnverifiedOverflow ? { totalPaymentUnverifiedIsLowerBound: true } : {}),
      },
    };
  }

  // Pages the whole set by id: the exact total, and the first ids for the warning.
  private async readUnresolved(tenantId: string): Promise<UnresolvedSet> {
    const set: UnresolvedSet = { total: 0, ids: [] };
    let afterId: string | null = null;
    for (;;) {
      const page = await this.charges.listPurgeUnresolvedByTenant(
        tenantId,
        afterId,
        PURGE_PROVIDER_PAGE_SIZE,
      );
      if (page.length === 0) return set;
      set.total += page.length;
      for (const charge of page) {
        if (set.ids.length < PURGE_PROVIDER_WARNING_ID_CAP) set.ids.push(charge.id);
      }
      afterId = page.at(-1)!.id;
    }
  }
}
