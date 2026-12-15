import { Inject, Injectable } from '@nestjs/common';
import {
  type ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';

export interface IsTenantPurgeRequestedUseCaseInput {
  tenantId: string;
}

export interface IsTenantPurgeRequestedUseCaseResult {
  purgeRequested: boolean;
}

/**
 * M27-S03c: the authoritative, uncached purge read every tenant writer makes inside its
 * transaction, after taking the tenant write lock. It goes through `findFreshByTenantId` (never
 * `CachingSubscriptionRepository`'s cache) on the caller's transaction connection, so a purge
 * request committed before the lock was granted is always seen. No subscription row means the
 * tenant is still being provisioned, which is not a purge (a purge is only created under B-R1 on
 * an existing subscription, and that row is kept). A failed read propagates: never fail open.
 */
@Injectable()
export class IsTenantPurgeRequestedUseCase {
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
  ) {}

  async execute(
    input: IsTenantPurgeRequestedUseCaseInput,
  ): Promise<IsTenantPurgeRequestedUseCaseResult> {
    const subscription = await this.subscriptions.findFreshByTenantId(input.tenantId);
    return { purgeRequested: subscription?.purgeRequestedAt != null };
  }
}
