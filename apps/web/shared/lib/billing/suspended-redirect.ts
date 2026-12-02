import type { TenantAccess } from './tenant-access';

// M25 interim target for a manager: the billing page is M26's, which repoints a suspended manager
// to it. The page below this path renders the manager notice for a `MANAGER` and the staff notice
// for `STAFF` (M25-S31a).
export const SUSPENDED_PATH = '/dashboard/suspended';

// The pages a suspended tenant's user must still reach: the login page and the notice itself, so
// the redirect cannot loop.
const REDIRECT_EXEMPT_PATHS: readonly string[] = ['/dashboard/login', SUSPENDED_PATH];

// The billing page and everything under it (the cancel page): the one place a suspended manager
// works (UC-117 A5).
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
// redirect. A `MANAGER` and a `STAFF` member both land on `/dashboard/suspended`, which branches on
// the role to pick the notice (UC-121); M26-S32 changes the manager's target to the billing page.
// The manager is never redirected away from the billing page itself (the loop guard, M26-S27): it is
// the one page a suspended manager works in. Staff never reach it (`proxy.ts` sends them to
// `/dashboard`, which lands them on the notice), so the guard is for the manager only.
export function resolveSuspendedRedirect({
  access,
  pathname,
  role,
}: SuspendedRedirectInput): string | null {
  if (!access || access.operational) return null;
  if (isExempt(pathname)) return null;
  if (role === 'MANAGER' && isUnder(pathname, BILLING_PATH)) return null;
  return SUSPENDED_PATH;
}

// The `/dashboard/suspended` page itself: a user of a suspended tenant stays on it; everyone else
// (an operational tenant, a failed read) goes back to the dashboard entry.
export function resolveSuspendedPageRedirect({
  access,
}: Pick<SuspendedRedirectInput, 'access'>): string | null {
  if (access && !access.operational) return null;
  return '/dashboard';
}
