import { SetMetadata } from '@nestjs/common';

export const ADMIT_TENANT_DENIAL_KEY = 'admitTenantDenial';

// Marks the one read that must answer for a tenant the backend denies under every policy (a purge
// was requested): the access state itself. `ActiveStaffGuard` asks the backend about the staff
// member with the tenant header, which that tenant refuses with `BILLING_TENANT_SUSPENDED`. On a
// marked route the guard admits that one denial and nothing else: a deactivated staff member, a
// stale session or any other error is still refused, so the check keeps its meaning for every
// ordinary tenant. Reserved for `GET /v1/billing/access`, which reads the backend route tenant-less
// and returns a role-reduced view; a business route never carries it.
export const AdmitTenantDenial = () => SetMetadata(ADMIT_TENANT_DENIAL_KEY, true);
