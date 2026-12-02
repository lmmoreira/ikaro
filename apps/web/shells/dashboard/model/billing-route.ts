// The billing section's routes, for the shell chrome (the bottom bar and the topbar).
//
// `/dashboard/billing` is a top-level page: the bottom bar stays (its own mobile action bar is lifted
// above it). `/dashboard/billing/cancel` is the cancel confirmation, a separate page built by M26-S31,
// and it is a drill-down like a service's deactivate page: the bar hides and the topbar shows a back
// link to the billing page.
const BILLING_CANCEL_PATH = '/dashboard/billing/cancel';

export function isBillingCancelRoute(pathname: string): boolean {
  return pathname === BILLING_CANCEL_PATH || pathname.startsWith(`${BILLING_CANCEL_PATH}/`);
}
