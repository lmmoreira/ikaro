import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import { CHARGE_REPOSITORY, type IChargeRepository } from '../ports/charge-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { loadTenantBillingStatusPage } from './list-tenant-billing-status.helpers';
import type {
  ListTenantBillingStatusUseCaseInput,
  ListTenantBillingStatusUseCaseResult,
} from './list-tenant-billing-status.types';

export type {
  ListTenantBillingStatusUseCaseInput,
  ListTenantBillingStatusUseCaseResult,
  TenantBillingStatusItem,
} from './list-tenant-billing-status.types';

/**
 * UC-111: the operator's read-only investigation lookup, one page of subscription facts and
 * Charge-derived facts per tenant (a lookup, never a daily worklist). The page's charge facts come
 * from one batched, tenant-scoped query (no query per row). Tenant names are Platform data and are
 * not returned.
 */
@Injectable()
export class ListTenantBillingStatusUseCase {
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  execute(
    input: ListTenantBillingStatusUseCaseInput,
  ): Promise<ListTenantBillingStatusUseCaseResult> {
    return loadTenantBillingStatusPage(this.subscriptions, this.charges, this.clock.now(), input);
  }
}
