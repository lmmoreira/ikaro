import type { TenantAccess } from './tenant-access';

// The suspended notice. A suspended `STAFF` member is sent here; a suspended `MANAGER` is sent to the
// billing page and only reaches this page by opening its address, where it renders the manager
// notice (with a link to the billing page). The page branches on the role.
export const SUSPENDED_PATH = '/dashboard/suspended';

// The pages a suspended tenant's user must still reach: the login page and the notice itself, so
// the redirect cannot loop.
const REDIRECT_EXEMPT_PATHS: readonly string[] = ['/dashboard/login', SUSPENDED_PATH];

// The billing page and everything under it (the cancel page): the one place a suspended manager
// works (UC-117 A5), and where a suspended manager is sent (UC-121).
const BILLING_PATH = '/dashboard/billing';

interface SuspendedRedirectInput {
  // `null` is a failed or unusable access read, which fails open.
  readonly access: TenantAccess | null;
  readonly pathname: string;
  readonly role: 'STAFF' | 'MANAGER';
}

function isUnder(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`);
}

function isExempt(pathname: string): boolean {
  return REDIRECT_EXEMPT_PATHS.some((path) => isUnder(pathname, path));
}

// Where a protected dashboard route sends a user whose tenant is suspended, or `null` for no
// redirect (UC-121). A `MANAGER` lands on the billing page, the one page a suspended manager works
// in, and is never redirected away from it (the loop guard); a `STAFF` member lands on
// `/dashboard/suspended`. Staff never reach the billing page (`proxy.ts` sends them to
// `/dashboard`, which lands them on the notice), so the guard is for the manager only.
export function resolveSuspendedRedirect({
  access,
  pathname,
  role,
}: SuspendedRedirectInput): string | null {
  if (!access || access.operational) return null;
  if (isExempt(pathname)) return null;
  if (role !== 'MANAGER') return SUSPENDED_PATH;
  return isUnder(pathname, BILLING_PATH) ? null : BILLING_PATH;
}

// The `/dashboard/suspended` page itself: a user of a suspended tenant stays on it; everyone else
// (an operational tenant, a failed read) goes back to the dashboard entry.
export function resolveSuspendedPageRedirect({
  access,
}: Pick<SuspendedRedirectInput, 'access'>): string | null {
  if (access && !access.operational) return null;
  return '/dashboard';
}
