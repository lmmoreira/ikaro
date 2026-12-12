import { CanActivate, ExecutionContext, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { throwProblemDetail } from '@ikaro/nestjs-http';
import {
  BILLING_PLATFORM_PORT,
  type IBillingPlatformPort,
} from '../../application/ports/billing-platform.port';

/**
 * The owner decision of the dashboard's "Somente Ikaro" routes (M26-S42, UC-111 / UC-112 /
 * UC-137), taken in the backend and nowhere else: the caller's tenant must be Ikaro's own
 * (`IBillingPlatformPort.isPlatformOwner`, Platform's `PlatformOwnerPolicy` on the tenant's slug).
 * Any other tenant, and a request with no tenant at all, gets `404`, not `403`, so the section is
 * not revealed. Runs after `ManagerRoleGuard` (a STAFF caller is refused there first).
 *
 * A Guard runs before `RequestInterceptor` builds `RequestContext`, so the tenant is read from
 * `x-tenant-id` (the BFF builds it from the caller's JWT and ignores any client-sent value, CLAUDE.md §2
 * invariant 10; the same trust boundary as `ManagerRoleGuard` and `TenantAccessGuard`).
 */
@Injectable()
export class PlatformOwnerGuard implements CanActivate {
  constructor(@Inject(BILLING_PLATFORM_PORT) private readonly platform: IBillingPlatformPort) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | string[] | undefined> }>();
    const raw = req.headers['x-tenant-id'];
    const tenantId = typeof raw === 'string' && raw.length > 0 ? raw : undefined;
    if (tenantId === undefined || !(await this.platform.isPlatformOwner(tenantId))) {
      throw throwProblemDetail(HttpStatus.NOT_FOUND, undefined, 'Not found');
    }
    return true;
  }
}
