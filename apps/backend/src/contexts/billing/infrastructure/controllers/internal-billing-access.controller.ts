import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common';
import { CanonicalParseUUIDPipe, NoFeatureGate, SuspensionAccess } from '@ikaro/nestjs-http';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import {
  TENANT_ACCESS_PORT,
  type TenantAccess,
  type TenantAccessPort,
} from '../../../../shared/ports/tenant-access.port';
import { mapBillingError } from '../http/billing-error.mapper';

// Tenant-less by design: `/internal/*` skips the RequestInterceptor, so the tenant is the explicit
// path parameter. Called by the BFF guard and the BFF access route (M25-S13). It serves the cached
// answer of the shared port, so a hot tenant costs one cache read, not a database read.
@UseGuards(InternalApiGuard)
@Controller('internal/billing')
export class InternalBillingAccessController {
  constructor(@Inject(TENANT_ACCESS_PORT) private readonly access: TenantAccessPort) {}

  // The full backend answer (reason and internal markers included): role reduction is the BFF's job.
  // The gate's own lookup. The BFF reads it with no `X-Tenant-ID` (the tenant is the path), because a
  // tenant with a purge requested is denied under every policy: a header would have the guard refuse
  // the very read that says so, and the caller would get that 403 instead of the denied access body
  // (`recoverAccessLookup` rethrows a 4xx). No feature owns it, and it
  // stays reachable while suspended.
  @Get('tenants/:tenantId/access')
  @NoFeatureGate()
  @SuspensionAccess('ANY_AUTHENTICATED')
  getAccess(@Param('tenantId', CanonicalParseUUIDPipe) tenantId: string): Promise<TenantAccess> {
    return this.access.getAccess(tenantId).catch(mapBillingError);
  }

  // Read by tenant-looping crons and the BFF, with no tenant to gate.
  @Get('suspended-tenant-ids')
  @NoFeatureGate()
  @SuspensionAccess('ANY_AUTHENTICATED')
  async listSuspendedTenantIds(): Promise<{ tenantIds: string[] }> {
    return { tenantIds: await this.access.listSuspendedTenantIds() };
  }
}
