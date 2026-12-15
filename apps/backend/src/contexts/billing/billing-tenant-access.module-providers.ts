import { Provider } from '@nestjs/common';
import { TENANT_ACCESS_PORT } from '../../shared/ports/tenant-access.port';
import { GetBookableUntilUseCase } from './application/use-cases/get-bookable-until.use-case';
import { GetTenantAccessUseCase } from './application/use-cases/get-tenant-access.use-case';
import { IsTenantPurgeRequestedUseCase } from './application/use-cases/is-tenant-purge-requested.use-case';
import { ListSuspendedTenantIdsUseCase } from './application/use-cases/list-suspended-tenant-ids.use-case';
import { ListTenantIdsNotEntitledToUseCase } from './application/use-cases/list-tenant-ids-not-entitled-to.use-case';
import { TenantAccessAdapter } from './infrastructure/adapters/tenant-access.adapter';

// What `TENANT_ACCESS_PORT` reads from Billing: the access decision, the bookable-until date, the
// purge flag (M27-S03c) and the two tenant-id lists. Split out of `billing.module.ts` to keep that
// file under the lint file-length cap, the way `billing-operator-persistence.module-providers.ts` is.
export const BILLING_TENANT_ACCESS_PROVIDERS: Provider[] = [
  GetTenantAccessUseCase,
  GetBookableUntilUseCase,
  IsTenantPurgeRequestedUseCase,
  ListSuspendedTenantIdsUseCase,
  ListTenantIdsNotEntitledToUseCase,
  { provide: TENANT_ACCESS_PORT, useClass: TenantAccessAdapter },
];
