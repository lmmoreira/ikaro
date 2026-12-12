import { Controller, Get, UseGuards } from '@nestjs/common';
import { NoFeatureGate, SuspensionAccess } from '@ikaro/nestjs-http';
import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import { RequestContext } from '../../../../shared/request/request-context';
import {
  GetOperatorContextUseCase,
  GetOperatorContextUseCaseResult,
} from '../../application/use-cases/get-operator-context.use-case';
import { mapBillingError } from '../http/billing-error.mapper';

// The one read the dashboard nav takes to decide whether to show "Somente Ikaro" (M26-S42). It is
// NOT behind `PlatformOwnerGuard`, so every MANAGER may ask, and every tenant but Ikaro's own gets
// `{ isPlatformOwner: false }` (a 404 here would make the nav fail for every ordinary manager).
// It lives apart from `BillingOwnerOperatorController`, whose every route is owner-only, so that
// class never needs a route-level exception to its guard.
@Controller('billing/operator')
@NoFeatureGate()
@SuspensionAccess('MANAGER_BILLING')
@UseGuards(ManagerRoleGuard)
export class BillingOperatorContextController {
  constructor(
    private readonly context: RequestContext,
    private readonly getOperatorContext: GetOperatorContextUseCase,
  ) {}

  @Get('context')
  operatorContext(): Promise<GetOperatorContextUseCaseResult> {
    return this.getOperatorContext
      .execute({ tenantId: this.context.tenantId })
      .catch(mapBillingError);
  }
}
