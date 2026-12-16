import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { TenantPurgeRequested } from '../../../../shared/purge/events/tenant-purge-requested.event';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import { loadSubscriptionForUpdate } from '../helpers/operator-billing.helpers';
import { BILLING_PLATFORM_PORT, IBillingPlatformPort } from '../ports/billing-platform.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../ports/tenant-purge-job-repository.port';

export interface RequestTenantPurgeUseCaseInput {
  tenantId: string;
  reason: PurgeReason;
  /** The caller's correlation id, carried onto `TenantPurgeRequested`. */
  correlationId: string;
}

export interface RequestTenantPurgeUseCaseResult {
  purgeJobId: string;
  status: 'REQUESTED';
}

/**
 * UC-132 step 2: the one way a tenant purge is admitted (every entry point calls it: the daily
 * sweep, the operator delete, a restore re-purge). Under B-R1 the subscription is read fresh and
 * `Subscription.assertPurgeAdmissible` applies the reason's own rule; then, in the same
 * transaction, the job is inserted `REQUESTED` (B-Q1 is the backstop for a second one),
 * `purge_requested_at` is set and `TenantPurgeRequested` is enqueued in the outbox. From that
 * commit the tenant is denied under every policy (M27-S03), on every instance once its cached
 * access answer expires: a `SUSPENDED` answer is cached up to 10 s (`CachingSubscriptionRepository`),
 * and the purge starts at least 24 h after the suspension, so nothing is in flight in that window;
 * reactivation, unsuspend and the payment link read the subscription under B-R1 and refuse at once.
 * It reads no feature flag: the callers
 * do. Ikaro's own tenant is resolved before the transaction through the existing platform port
 * (a cross-context read, never inside the locked section), like `SetTenantExemptUseCase`.
 *
 * It does not audit and it does not take evidence of authorization: S17 adds the audit argument
 * and S13b the independent evidence; every write stays inside the one callback below so those
 * extensions join the same transaction.
 */
@Injectable()
export class RequestTenantPurgeUseCase {
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(TENANT_PURGE_JOB_REPOSITORY) private readonly jobs: ITenantPurgeJobRepository,
    @Inject(OUTBOX_PUBLISHER) private readonly outbox: IOutboxPublisher,
    @Inject(BILLING_PLATFORM_PORT) private readonly platform: IBillingPlatformPort,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(input: RequestTenantPurgeUseCaseInput): Promise<RequestTenantPurgeUseCaseResult> {
    const isPlatformOwner = await this.platform.isPlatformOwner(input.tenantId);
    return this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, input.tenantId);
      const now = this.clock.now();
      subscription.assertPurgeAdmissible(input.reason, now, isPlatformOwner);
      const job = TenantPurgeJob.create({
        tenantId: input.tenantId,
        reason: input.reason,
        now,
      });
      subscription.requestPurge(now);
      await this.jobs.save(job);
      await this.subscriptions.save(subscription);
      await this.outbox.publish(
        new TenantPurgeRequested(input.tenantId, input.correlationId, {
          purgeJobId: job.id,
          reason: input.reason,
        }),
      );
      return { purgeJobId: job.id, status: 'REQUESTED' as const };
    });
  }
}
