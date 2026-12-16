import { Inject, Injectable } from '@nestjs/common';
import {
  BILLING_ACCESS_CACHE_CONTROL,
  type IBillingAccessCacheControl,
} from '../ports/billing-access-cache-control.port';

export interface EvictTenantAccessCacheUseCaseInput {
  tenantId: string;
}

export interface EvictTenantAccessCacheUseCaseResult {
  tenantId: string;
}

/**
 * Dev-only: drops one tenant's cached access answer so the next read reflects rows that were
 * edited with SQL. Registered only outside production (`DevBillingModule`).
 */
@Injectable()
export class EvictTenantAccessCacheUseCase {
  constructor(
    @Inject(BILLING_ACCESS_CACHE_CONTROL) private readonly cache: IBillingAccessCacheControl,
  ) {}

  async execute(
    input: EvictTenantAccessCacheUseCaseInput,
  ): Promise<EvictTenantAccessCacheUseCaseResult> {
    await this.cache.evict(input.tenantId);
    return { tenantId: input.tenantId };
  }
}
