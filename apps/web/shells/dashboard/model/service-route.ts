export interface ServiceRouteMatch {
  readonly serviceId: string;
  readonly action: 'edit' | 'deactivate';
}

const SERVICE_ROUTE = /^\/dashboard\/services\/([^/]+)\/(edit|deactivate)$/;

export function matchServiceRoute(pathname: string): ServiceRouteMatch | null {
  const match = SERVICE_ROUTE.exec(pathname);
  if (!match) return null;

  return {
    serviceId: match[1],
    action: match[2] as ServiceRouteMatch['action'],
  };
}

export function isServiceCreateRoute(pathname: string): boolean {
  return pathname === '/dashboard/services/new';
}

// A new service starts active, but only when its form will mount: a locked tenant gets the gate
// instead, so nothing would ever clear a badge seeded for it.
export function resolveServiceCreateSeed(pathname: string, locked: boolean): true | null {
  return isServiceCreateRoute(pathname) && !locked ? true : null;
}
