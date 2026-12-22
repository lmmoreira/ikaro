// The billing section's routes, for the shell chrome (the bottom bar and the topbar).
//
// `/dashboard/billing` is a top-level page: the bottom bar stays (its own mobile action bar is lifted
// above it). `/dashboard/billing/cancel` is the cancel confirmation, a separate page built by M26-S31,
// and `/dashboard/billing/discard` the discard confirmation (M27-S20): both are drill-downs like a
// service's deactivate page: the bar hides and the topbar shows a back link to the billing page.
const BILLING_CANCEL_PATH = '/dashboard/billing/cancel';

export function isBillingCancelRoute(pathname: string): boolean {
  return pathname === BILLING_CANCEL_PATH || pathname.startsWith(`${BILLING_CANCEL_PATH}/`);
}

const BILLING_DISCARD_PATH = '/dashboard/billing/discard';

// The discard confirmation of a never-paid tenant (M27-S20, UC-141): a drill-down like the cancel page.
export function isBillingDiscardRoute(pathname: string): boolean {
  return pathname === BILLING_DISCARD_PATH || pathname.startsWith(`${BILLING_DISCARD_PATH}/`);
}

const BILLING_PAGE_PATH = '/dashboard/billing';

// The whole billing section: the page, the cancel page and any page added under it. The section
// carries its own alerts, so a banner that repeats them stays off every route of it. Whole path
// segments only: `/dashboard/billing-other` is not part of it.
export function isBillingSectionRoute(pathname: string): boolean {
  return pathname === BILLING_PAGE_PATH || pathname.startsWith(`${BILLING_PAGE_PATH}/`);
}
