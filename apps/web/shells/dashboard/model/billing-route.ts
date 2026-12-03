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

// The billing page itself, the only route whose topbar shows the subscription status badge. The
// cancel page and any later billing drill-down keep their own topbar.
const BILLING_PAGE_PATH = '/dashboard/billing';

export function isBillingPageRoute(pathname: string): boolean {
  return pathname === BILLING_PAGE_PATH || pathname === `${BILLING_PAGE_PATH}/`;
}
