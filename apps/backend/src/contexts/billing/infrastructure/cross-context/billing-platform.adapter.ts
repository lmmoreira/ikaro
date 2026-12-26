import { Inject, Injectable } from '@nestjs/common';
import { PlatformErrorCode } from '@ikaro/types/protocol/errors';
import { GetTenantBillingInfoUseCase } from '../../../platform/application/use-cases/get-tenant-billing-info.use-case';
import {
  PLATFORM_OWNER_POLICY,
  PlatformOwnerPolicy,
} from '../../../platform/domain/platform-owner.policy';
import { GetTenantsUseCase } from '../../../platform/application/use-cases/get-tenants.use-case';
import { ListTenantsCreatedBeforeUseCase } from '../../../platform/application/use-cases/list-tenants-created-before.use-case';
import type {
  BillingTenantCursor,
  BillingTenantIdentity,
  BillingTenantInfo,
  IBillingPlatformPort,
} from '../../application/ports/billing-platform.port';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';

/** Billing's one read of Platform (a permitted edge): the tenant's creation time and settings basics. */
@Injectable()
export class BillingPlatformAdapter implements IBillingPlatformPort {
  constructor(
    private readonly getTenantBillingInfo: GetTenantBillingInfoUseCase,
    private readonly listTenantsCreatedBeforeUseCase: ListTenantsCreatedBeforeUseCase,
    private readonly getTenants: GetTenantsUseCase,
    @Inject(PLATFORM_OWNER_POLICY) private readonly ownerPolicy: PlatformOwnerPolicy,
  ) {}

  async isPlatformOwner(tenantId: string): Promise<boolean> {
    try {
      const info = await this.getTenantBillingInfo.execute({ tenantId });
      return this.ownerPolicy.isOwner(info.slug);
    } catch (err: unknown) {
      if (isTenantNotFound(err)) return false;
      throw err;
    }
  }

  async getTenantIdentities(tenantIds: readonly string[]): Promise<BillingTenantIdentity[]> {
    if (tenantIds.length === 0) return [];
    const { items } = await this.getTenants.execute({ ids: [...tenantIds] });
    return items.map((t) => ({
      tenantId: t.id,
      name: t.name,
      slug: t.slug,
      isPlatformOwner: this.ownerPolicy.isOwner(t.slug),
    }));
  }

  listTenantsCreatedBefore(
    cutoff: Date,
    limit: number,
    after?: BillingTenantCursor,
  ): Promise<BillingTenantInfo[]> {
    return this.listTenantsCreatedBeforeUseCase.execute({ cutoff, limit, after });
  }

  async getTenantInfo(tenantId: string): Promise<BillingTenantInfo> {
    try {
      return await this.getTenantBillingInfo.execute({ tenantId });
    } catch (err: unknown) {
      // Platform's error stays on this side of the boundary: Billing sees only its own typed one.
      // Matched by its wire code, so the adapter's only Platform import is the one use case.
      if (isTenantNotFound(err)) throw new BillingTenantNotFoundError(tenantId);
      throw err;
    }
  }
}

function isTenantNotFound(err: unknown): boolean {
  return (
    err instanceof Error &&
    'code' in err &&
    (err as { code: unknown }).code === PlatformErrorCode.TENANT_NOT_FOUND
  );
}
