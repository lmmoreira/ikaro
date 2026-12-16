import { Inject, Injectable } from '@nestjs/common';
import {
  type ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';

export interface ListPurgingTenantIdsUseCaseResult {
  tenantIds: string[];
}

/**
 * M27-S21: the batch read of tenants with a purge requested, for the loyalty crons that run outside
 * `TenantJobRunner` (they must keep running for a suspended tenant but never for one being erased).
 * Ids only.
 */
@Injectable()
export class ListPurgingTenantIdsUseCase {
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
  ) {}

  async execute(): Promise<ListPurgingTenantIdsUseCaseResult> {
    return { tenantIds: await this.subscriptions.listPurgingTenantIds() };
  }
}
