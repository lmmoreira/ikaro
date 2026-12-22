import { Inject, Injectable } from '@nestjs/common';
import { TenantPurgeRequesterService } from '../services/tenant-purge-requester.service';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import {
  PurgeInProgressError,
  PurgeNotAllowedError,
  PurgeProtectedError,
} from '../../domain/errors/purge.errors';
import type { Subscription } from '../../domain/subscription.aggregate';
import { resolveBillingRecipientEmail } from '../helpers/billing-recipient-email.helper';
import { loadSubscriptionForUpdate } from '../helpers/operator-billing.helpers';
import {
  BILLING_ACCOUNT_REPOSITORY,
  IBillingAccountRepository,
} from '../ports/billing-account-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';

export interface SweepTenantPurgeUseCaseInput {
  tenantId: string;
  correlationId: string;
}

/**
 * What the sweep did for one subscription: `WARNED` marked the seven-day warning and queued the
 * e-mail, `PURGE_REQUESTED` asked the coordinator for the purge, `NOT_ADMITTED` is a purge the
 * coordinator refused under its own lock (the tenant was reactivated, paid or discarded no longer
 * between the read and the lock), `UNCHANGED` is anything not yet due.
 */
export type SweepTenantPurgeOutcome =
  'NOT_FOUND' | 'UNCHANGED' | 'WARNED' | 'PURGE_REQUESTED' | 'NOT_ADMITTED';

export interface SweepTenantPurgeUseCaseResult {
  outcome: SweepTenantPurgeOutcome;
}

/**
 * UC-132 steps 1 and 2 for one subscription, the daily clean-up's unit of work:
 * 1. a suspended tenant not yet warned whose nominal deadline is within seven days is marked warned
 *    and `TenantPurgeWarning` is enqueued by the aggregate in the same transaction (B-R1 held; no
 *    network I/O inside it);
 * 2. a warned tenant whose effective date (the later of the deadline and the mark + 7 days) has been
 *    reached, or a discarded tenant 24 hours after its suspension, is handed to
 *    `TenantPurgeRequesterService`, which takes B-R1 itself and re-checks the whole rule. The purge is
 *    requested *outside* this use case's own transaction because `txManager.run()` never joins one.
 * The decision is read without a lock; the lock-protected re-check happens in each branch, so a
 * reactivation that wins the race is skipped, never purged.
 */
@Injectable()
export class SweepTenantPurgeUseCase {
  private readonly logger = new AppLogger(SweepTenantPurgeUseCase.name);

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly requestPurge: TenantPurgeRequesterService,
  ) {}

  async execute(input: SweepTenantPurgeUseCaseInput): Promise<SweepTenantPurgeUseCaseResult> {
    const { tenantId, correlationId } = input;
    const snapshot = await this.subscriptions.findFreshByTenantId(tenantId);
    if (snapshot === null) return { outcome: 'NOT_FOUND' };
    const now = this.clock.now();
    if (snapshot.isPurgeWarningDue(now)) {
      return { outcome: await this.warn(snapshot, correlationId) };
    }
    const reason = this.purgeReasonDue(snapshot, now);
    if (reason === null) return { outcome: 'UNCHANGED' };
    return { outcome: await this.requestOrSkip(tenantId, reason, correlationId) };
  }

  // The reason a purge may be requested now, from the unlocked read; `null` while nothing is due.
  // The coordinator applies the real admission rule under the lock.
  private purgeReasonDue(snapshot: Subscription, now: Date): PurgeReason | null {
    if (snapshot.status !== 'SUSPENDED' || snapshot.exempt || snapshot.purgeRequestedAt !== null) {
      return null;
    }
    const purgeAt = snapshot.purgeAt;
    if (purgeAt === null || now.getTime() < purgeAt.getTime()) return null;
    if (snapshot.suspensionReason === 'SELF_DISCARD') return 'SELF_SERVICE_DISCARD';
    return snapshot.purgeWarning7SentAt === null ? null : 'SUSPENSION_AGE';
  }

  private async warn(
    snapshot: Subscription,
    correlationId: string,
  ): Promise<'WARNED' | 'UNCHANGED'> {
    const account = await this.accounts.findByTenantId(snapshot.tenantId);
    const recipientEmail = resolveBillingRecipientEmail(snapshot.exempt, account);
    const warned = await this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, snapshot.tenantId);
      const marked = subscription.markPurgeWarned(this.clock.now(), correlationId, recipientEmail);
      if (marked) await this.subscriptions.save(subscription);
      return marked;
    });
    if (!warned) return 'UNCHANGED';
    this.logger.log('billing_purge_warning_marked', {
      tenantId: snapshot.tenantId,
      correlationId,
    });
    return 'WARNED';
  }

  private async requestOrSkip(
    tenantId: string,
    reason: PurgeReason,
    correlationId: string,
  ): Promise<'PURGE_REQUESTED' | 'NOT_ADMITTED'> {
    try {
      await this.requestPurge.request({ tenantId, reason, correlationId });
    } catch (err) {
      if (
        err instanceof PurgeNotAllowedError ||
        err instanceof PurgeInProgressError ||
        err instanceof PurgeProtectedError
      ) {
        this.logger.log('billing_purge_not_admitted', {
          tenantId,
          correlationId,
          reason,
          refusal: err.name,
        });
        return 'NOT_ADMITTED';
      }
      throw err;
    }
    this.logger.log('billing_purge_requested_by_sweep', { tenantId, correlationId, reason });
    return 'PURGE_REQUESTED';
  }
}
