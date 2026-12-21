import { Inject, Injectable } from '@nestjs/common';
import type { BillingDiscardResponse } from '@ikaro/types';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import {
  DiscardNotAllowedError,
  SlugConfirmationMismatchError,
} from '../../domain/errors/purge.errors';
import { loadSubscriptionForUpdate } from '../helpers/operator-billing.helpers';
import { BILLING_PLATFORM_PORT, type IBillingPlatformPort } from '../ports/billing-platform.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { TENANT_PURGE_FLAG, type TenantPurgeFlag } from '../ports/tenant-purge-flag.port';

export interface DiscardTrialUseCaseInput {
  tenantId: string;
  correlationId: string;
  /** The slug the manager typed to confirm. */
  confirmSlug: string;
}

export type DiscardTrialUseCaseResult = BillingDiscardResponse;

/**
 * UC-141: the manager discards a never-paid tenant. A suspension, not a purge request: the
 * aggregate (`Subscription.discard`) suspends it with `SELF_DISCARD`, and the daily sweep (M27-S22)
 * requests the purge once `suspended_at + 24 h` has passed. Nothing is erased, and no provider call
 * is made, here.
 *
 * The rollout flags and the typed slug are checked first, with no lock: a flag is fixed for the
 * process and the slug cannot change while the tenant exists. Everything that can change between
 * the click and the commit (ever paid, exempt, the suspension reason, a purge requested) is decided
 * by the aggregate under B-R1, the subscription row lock, which is the only lock taken. A second
 * discard of a discarded tenant answers the same `purgeAt` and writes nothing.
 */
@Injectable()
export class DiscardTrialUseCase {
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(BILLING_PLATFORM_PORT) private readonly platform: IBillingPlatformPort,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
    @Inject(TENANT_PURGE_FLAG) private readonly flag: TenantPurgeFlag,
  ) {}

  async execute(input: DiscardTrialUseCaseInput): Promise<DiscardTrialUseCaseResult> {
    if (!this.flag.isEnabled() || !this.flag.isAutomaticEnabled()) {
      throw new DiscardNotAllowedError('Discarding a trial is not available yet');
    }
    const tenant = await this.platform.getTenantInfo(input.tenantId);
    if (tenant.slug !== input.confirmSlug) throw new SlugConfirmationMismatchError();
    return this.discardLocked(input);
  }

  // The save stays inline in this callback (the `transactional-save` rule).
  private discardLocked(input: DiscardTrialUseCaseInput): Promise<DiscardTrialUseCaseResult> {
    return this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, input.tenantId);
      const changed = subscription.discard(this.clock.now(), input.correlationId);
      if (changed) await this.subscriptions.save(subscription);
      // Suspended by `discard`, so the date exists: `suspended_at + 24 h`.
      return { purgeAt: (subscription.purgeAt as Date).toISOString() };
    });
  }
}
