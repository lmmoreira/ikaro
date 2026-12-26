// The "Somente Ikaro" routes (M26-S42), for the shell chrome: the topbar title and back link, the
// bottom bar (hidden on a drill-down, as on every other section's detail pages) and the section's
// create action. Whole path segments only.
//
//   /dashboard/platform/accounts                                  list (top level)
//   /dashboard/platform/accounts/<tenantId>/<action>              suspend | unsuspend | grace | exempt | delete | purge
//                                                                 (the purge page takes `?job=<id>`; the query is not part of the pathname)
//   /dashboard/platform/prices                                    list (top level)
//   /dashboard/platform/prices/adjust | new                       bulk adjust (and its preview), new price
//   /dashboard/platform/prices/<feature>/<country>/<tier>/<act>   schedule | unselect

export type PlatformAccountAction =
  'suspend' | 'unsuspend' | 'grace' | 'exempt' | 'delete' | 'purge';
export type PlatformPriceAction = 'adjust' | 'new' | 'schedule' | 'unselect';

export type PlatformRouteMatch =
  | { readonly kind: 'accounts' }
  | {
      readonly kind: 'accountAction';
      readonly tenantId: string;
      readonly action: PlatformAccountAction;
    }
  | { readonly kind: 'prices' }
  | { readonly kind: 'priceAction'; readonly action: PlatformPriceAction };

const ACCOUNT_ACTION =
  /^\/dashboard\/platform\/accounts\/([^/]+)\/(suspend|unsuspend|grace|exempt|delete|purge)\/?$/;
const PRICE_BULK_ACTION = /^\/dashboard\/platform\/prices\/(adjust|new)\/?$/;
const PRICE_ROW_ACTION =
  /^\/dashboard\/platform\/prices\/[^/]+\/[^/]+\/[^/]+\/(schedule|unselect)\/?$/;

export function matchPlatformRoute(pathname: string): PlatformRouteMatch | null {
  if (/^\/dashboard\/platform\/accounts\/?$/.test(pathname)) return { kind: 'accounts' };
  if (/^\/dashboard\/platform\/prices\/?$/.test(pathname)) return { kind: 'prices' };

  const account = ACCOUNT_ACTION.exec(pathname);
  if (account) {
    return {
      kind: 'accountAction',
      tenantId: account[1] ?? '',
      action: account[2] as PlatformAccountAction,
    };
  }
  const priceAction = PRICE_BULK_ACTION.exec(pathname) ?? PRICE_ROW_ACTION.exec(pathname);
  if (priceAction) {
    return { kind: 'priceAction', action: priceAction[1] as PlatformPriceAction };
  }
  return null;
}

// A page that acts on one account or price, or builds a change: the bar hides and the topbar shows a
// back link, like a service's deactivate page. The two lists are top-level pages and keep the bar.
export function isPlatformDrillDownRoute(pathname: string): boolean {
  const match = matchPlatformRoute(pathname);
  return match?.kind === 'accountAction' || match?.kind === 'priceAction';
}

export interface PlatformCreateAction {
  readonly href: string;
  readonly label: string;
}

// The prices list's "+ Novo preço" (the topbar button on desktop, the floating `+` on mobile): only on
// that list. The accounts list has no create action.
export function resolvePlatformCreateAction(
  pathname: string,
  newPriceLabel: string,
): PlatformCreateAction | null {
  return matchPlatformRoute(pathname)?.kind === 'prices'
    ? { href: '/dashboard/platform/prices/new', label: newPriceLabel }
    : null;
}
