import { Module } from '@nestjs/common';
import { RequestModule } from '../../shared/request/request.module';
import { GetOperatorContextUseCase } from './application/use-cases/get-operator-context.use-case';
import { ListOperatorAccountsUseCase } from './application/use-cases/list-operator-accounts.use-case';
import { ListOperatorPricesUseCase } from './application/use-cases/list-operator-prices.use-case';
import { BillingOperatorContextController } from './infrastructure/controllers/billing-operator-context.controller';
import { BillingOwnerOperatorController } from './infrastructure/controllers/billing-owner-operator.controller';

// The platform owner's dashboard entry to the operator cases (M26-S42, UC-111 / UC-112 / UC-137): a
// second HTTP entry over the same use cases the key-guarded `/internal/*` routes call, on the
// manager's own session. It sits in its own module, imported by `BillingModule`, so the shared
// module stays under the file-length rule. The caller's `RequestContext` comes from `RequestModule`; everything else it injects comes from `BillingModule`, which
// is `@Global()` and exports the operator write use cases and the ports below. The route guards
// (`ManagerRoleGuard`, `PlatformOwnerGuard`) are built per controller and need no provider here.
@Module({
  imports: [RequestModule],
  controllers: [BillingOwnerOperatorController, BillingOperatorContextController],
  providers: [GetOperatorContextUseCase, ListOperatorAccountsUseCase, ListOperatorPricesUseCase],
})
export class BillingOwnerOperatorModule {}
