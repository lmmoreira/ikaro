import { SetMetadata } from '@nestjs/common';

export const SKIP_ACTIVE_STAFF_CHECK_KEY = 'skipActiveStaffCheck';

// Marks the one read that must answer for a tenant the backend denies under every policy (a purge
// was requested): the access state itself. `ActiveStaffGuard` asks the backend about the staff
// member with the tenant header, which that tenant refuses, so without this the caller would get
// that 403 instead of the denied access body. Reserved for `GET /v1/billing/access`, which reads the
// backend route tenant-less and returns a role-reduced view; a business route never carries it.
export const SkipActiveStaffCheck = () => SetMetadata(SKIP_ACTIVE_STAFF_CHECK_KEY, true);
