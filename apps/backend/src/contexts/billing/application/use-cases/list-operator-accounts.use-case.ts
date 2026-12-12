import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import { BILLING_PLATFORM_PORT, type IBillingPlatformPort } from '../ports/billing-platform.port';
import { CHARGE_REPOSITORY, type IChargeRepository } from '../ports/charge-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { loadTenantBillingStatusPage } from './list-tenant-billing-status.helpers';
import type {
  ListTenantBillingStatusUseCaseInput,
  TenantBillingStatusItem,
} from './list-tenant-billing-status.types';

export type ListOperatorAccountsUseCaseInput = ListTenantBillingStatusUseCaseInput;

/** An account row of the owner's list: the billing facts of UC-111 plus the tenant's name and slug. */
export interface OperatorAccountItem extends TenantBillingStatusItem {
  /** `null` when the tenant row is gone (an orphan subscription): the page still renders. */
  name: string | null;
  slug: string | null;
}

export interface ListOperatorAccountsUseCaseResult {
  items: OperatorAccountItem[];
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}

/**
 * UC-111, the owner's dashboard list: the same investigation page as the key-guarded
 * `GET /internal/billing/tenants`, with each tenant's name and slug added from ONE batched
 * Platform read keyed by the page's ids (never a join, never a read per row). An id Platform does
 * not know leaves its name and slug `null` instead of failing the page.
 */
@Injectable()
export class ListOperatorAccountsUseCase {
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY) private readonly subscriptions: ISubscriptionRepository,
    @Inject(CHARGE_REPOSITORY) private readonly charges: IChargeRepository,
    @Inject(BILLING_PLATFORM_PORT) private readonly platform: IBillingPlatformPort,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(
    input: ListOperatorAccountsUseCaseInput,
  ): Promise<ListOperatorAccountsUseCaseResult> {
    const page = await loadTenantBillingStatusPage(
      this.subscriptions,
      this.charges,
      this.clock.now(),
      input,
    );
    const identities = await this.platform.getTenantIdentities(page.items.map((i) => i.tenantId));
    const byTenant = new Map(identities.map((identity) => [identity.tenantId, identity]));
    return {
      ...page,
      items: page.items.map((item) => ({
        ...item,
        name: byTenant.get(item.tenantId)?.name ?? null,
        slug: byTenant.get(item.tenantId)?.slug ?? null,
      })),
    };
  }
}
