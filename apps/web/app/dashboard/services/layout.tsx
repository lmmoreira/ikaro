import Link from 'next/link';
import { headers } from 'next/headers';
import { Button } from '@/shared/components/ui/button';
import { DashboardLayoutShell } from '@/shells/dashboard/components/DashboardLayoutShell';
import { getAccessToken } from '@/features/auth/get-access-token';
import { decodeJwtPayload } from '@/features/auth/decode-jwt';
import {
  isShellRouteLocked,
  loadDashboardShellContext,
} from '@/shells/dashboard/model/dashboard-shell-context';
import {
  loadServiceDetailRouteData,
  loadServiceEditRouteData,
} from '@/shells/dashboard/model/service-route.server';
import {
  matchServiceRoute,
  resolveServiceCreateSeed,
} from '@/shells/dashboard/model/service-route';
import { createTranslator } from 'next-intl';
import { buildServiceTopbarBadge } from '@/features/booking/model/topbar-badge';

interface ServicesLayoutProps {
  readonly children: React.ReactNode;
}

export default async function ServicesLayout({
  children,
}: ServicesLayoutProps): Promise<React.JSX.Element> {
  const token = await getAccessToken();
  const payload = decodeJwtPayload(token);
  const hdrs = await headers();
  const pathname = hdrs.get('x-pathname') ?? '/dashboard/services';
  const shell = await loadDashboardShellContext(token, payload);
  const t = createTranslator<IntlMessages, 'dashboard.servicesPage'>({
    locale: shell.locale,
    messages: shell.messages as IntlMessages,
    namespace: 'dashboard.servicesPage',
  });
  const serviceRouteMatch = matchServiceRoute(pathname);
  // A new service starts active; an existing one shows its own status.
  let initialServiceActive: boolean | null = resolveServiceCreateSeed(
    pathname,
    isShellRouteLocked(shell),
  );
  const createAction =
    pathname === '/dashboard/services'
      ? { href: '/dashboard/services/new', label: t('create') }
      : null;

  // A tenant without BOOKING gets the locked page: the service read would be refused and its
  // error would replace the page the gate renders.
  if (serviceRouteMatch && !isShellRouteLocked(shell)) {
    // The edit page renders the intake schema too, so on that route the layout uses the same
    // composite loader (cache() dedupes it with the page's call); other routes stay service-only.
    const { service } =
      serviceRouteMatch.action === 'edit'
        ? await loadServiceEditRouteData(token, serviceRouteMatch.serviceId)
        : await loadServiceDetailRouteData(token, serviceRouteMatch.serviceId);
    initialServiceActive = service.isActive;
  }

  return (
    <DashboardLayoutShell
      key={serviceRouteMatch?.serviceId ?? 'dashboard-shell'}
      shell={shell}
      topbarStatusProps={{
        initialTopbarBadge:
          initialServiceActive === null ? null : buildServiceTopbarBadge(initialServiceActive, t),
      }}
      topbarAction={
        createAction ? (
          <Button asChild size="sm" className="topbar-create-btn hidden lg:inline-flex">
            <Link href={createAction.href}>+ {createAction.label}</Link>
          </Button>
        ) : null
      }
    >
      {children}
    </DashboardLayoutShell>
  );
}
