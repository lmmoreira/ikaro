import { Controller, HttpCode, HttpStatus, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { CanonicalParseUUIDPipe, NoFeatureGate, SuspensionAccess } from '@ikaro/nestjs-http';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import { PlatformAdminGuard } from '../../../../shared/guards/platform-admin.guard';
import {
  EvictTenantAccessCacheUseCase,
  EvictTenantAccessCacheUseCaseResult,
} from '../../application/use-cases/evict-tenant-access-cache.use-case';

// Both operator-key guards, like the provider-simulate route. Registered only in `local` and
// `staging` (`DevBillingModule.register`).
@UseGuards(InternalApiGuard, PlatformAdminGuard)
@NoFeatureGate()
@SuspensionAccess('ANY_AUTHENTICATED')
@Controller('internal/dev/billing/tenants')
export class InternalDevBillingAccessController {
  constructor(
    @Inject(EvictTenantAccessCacheUseCase)
    private readonly evictAccessCache: Pick<EvictTenantAccessCacheUseCase, 'execute'>,
  ) {}

  @Post(':tenantId/evict-access')
  @HttpCode(HttpStatus.OK)
  evict(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
  ): Promise<EvictTenantAccessCacheUseCaseResult> {
    return this.evictAccessCache.execute({ tenantId });
  }
}
