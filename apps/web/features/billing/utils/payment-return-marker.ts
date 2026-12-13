// The way back from the provider's hosted payment page (UC-119). The provider may send the manager
// back to `/dashboard/billing?payment=return&charge={id}`; whether it honours that return URL is not
// guaranteed (Asaas refuses a return URL until a site is registered on the account), so "Pagar agora" also leaves a marker in
// `sessionStorage` and either one means "the manager came back from paying charge X".
//
// The marker is scoped by tenant like the chatbot's storage: one browser tab can switch tenants, and a
// charge of one tenant must never be reported under another's session.

const MARKER_PREFIX = 'billing.payReturn:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RETURN_PARAM = 'payment';
const CHARGE_PARAM = 'charge';

function markerKey(tenantId: string): string {
  return `${MARKER_PREFIX}${tenantId}`;
}

function asChargeId(value: string | null): string | null {
  return value !== null && UUID.test(value) ? value : null;
}

// Storage can throw (a blocked or private window): the page then simply has no marker.
function readMarker(tenantId: string): string | null {
  try {
    return asChargeId(globalThis.sessionStorage.getItem(markerKey(tenantId)));
  } catch {
    return null;
  }
}

function clearMarker(tenantId: string): void {
  try {
    globalThis.sessionStorage.removeItem(markerKey(tenantId));
  } catch {
    // Nothing stored, nothing to clear.
  }
}

// Written when the hosted page is about to open, so a provider that ignores the return URL still
// brings the manager back to a page that recognises the return.
export function rememberPaymentStarted(tenantId: string, chargeId: string): void {
  try {
    globalThis.sessionStorage.setItem(markerKey(tenantId), chargeId);
  } catch {
    // The return URL is the other way back; without storage only the marker is lost.
  }
}

// Removes `payment` and `charge` from the address bar and keeps everything else (`?tab=`, the hash).
function stripReturnParams(params: URLSearchParams): void {
  params.delete(RETURN_PARAM);
  params.delete(CHARGE_PARAM);
  const { pathname, hash } = globalThis.location;
  const query = params.toString();
  const search = query === '' ? '' : `?${query}`;
  globalThis.history.replaceState(null, '', `${pathname}${search}${hash}`);
}

// Reads the return in one synchronous step and clears it **before** returning, so the caller's
// `payment-return` call is the only one: a reload or a second effect run finds nothing left. The
// charge in the address wins over a marker for another charge (the provider just sent it); a charge
// that is not a UUID is ignored because it ends up in a request path.
export function consumePaymentReturn(tenantId: string): string | null {
  const params = new URLSearchParams(globalThis.location.search);
  const fromUrl =
    params.get(RETURN_PARAM) === 'return' ? asChargeId(params.get(CHARGE_PARAM)) : null;
  const fromMarker = readMarker(tenantId);

  clearMarker(tenantId);
  if (params.has(RETURN_PARAM) || params.has(CHARGE_PARAM)) stripReturnParams(params);

  return fromUrl ?? fromMarker;
}
