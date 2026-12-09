import { headers } from 'next/headers';
import { getAccessToken } from '@/features/auth/get-access-token';
import { notFound } from 'next/navigation';
import { createTranslator } from 'next-intl';
import { decodeJwtPayload } from '@/features/auth/decode-jwt';
import { FeatureGate } from '@/features/billing/components/FeatureGate';
import { getTalkToUsHref } from '@/features/billing/utils/talk-to-us';
import { LocaleProvider } from '@/providers/locale-provider';
import { FormattingProvider } from '@/providers/formatting-provider';
import { TenantProvider } from '@/providers/tenant-provider';
import { DashboardShell } from '@/shells/dashboard/components/DashboardShell';
import { DashboardTopbarStatusProvider } from '@/shells/dashboard/components/topbar-status-context';
import {
  BookingDetailFetchError,
  fetchStaffBookingDetail,
} from '@/features/booking/api/booking.server';
import { buildBookingTopbarBadge } from '@/features/booking/model/topbar-badge';
import { matchBookingDetailRoute } from '@/shells/dashboard/model/booking-route';
import type { DashboardTopbarBadge } from '@/shells/dashboard/components/topbar-status-context';
import {
  isShellRouteLocked,
  loadDashboardShellContext,
  resolveDashboardDateFormat,
} from '@/shells/dashboard/model/dashboard-shell-context';

interface ProtectedLayoutProps {
  readonly children: React.ReactNode;
}

export default async function ProtectedLayout({
  children,
}: ProtectedLayoutProps): Promise<React.JSX.Element> {
  const token = await getAccessToken();
  const payload = decodeJwtPayload(token);

  const hdrs = await headers();
  const pathname = hdrs.get('x-pathname') ?? '/';
  const bookingRouteMatch = matchBookingDetailRoute(pathname);
  let initialTopbarBadge: DashboardTopbarBadge | null = null;

  const shell = await loadDashboardShellContext(token, payload);
  // A tenant without BOOKING gets the locked page: the detail read would be refused and its
  // error would replace the page the gate renders.
  if (bookingRouteMatch && !isShellRouteLocked(shell)) {
    try {
      const booking = await fetchStaffBookingDetail(token, bookingRouteMatch.bookingId);
      const t = createTranslator<IntlMessages, 'dashboard.bookingDetail'>({
        locale: shell.locale,
        messages: shell.messages as IntlMessages,
        namespace: 'dashboard.bookingDetail',
      });
      initialTopbarBadge = buildBookingTopbarBadge(booking.status, t);
    } catch (err) {
      if (err instanceof BookingDetailFetchError && err.status === 404) {
        notFound();
      }
      throw err;
    }
  }

  return (
    <LocaleProvider locale={shell.locale} messages={shell.messages}>
      <FormattingProvider
        locale={shell.formatting.locale}
        currency={shell.formatting.currency}
        timezone={shell.formatting.timezone}
        dateFormat={resolveDashboardDateFormat(shell.formatting)}
        timeFormat={shell.formatting.timeFormat}
      >
        <TenantProvider tenantId={shell.tenantId} tenantSlug={shell.tenantSlug} role={shell.role}>
          <DashboardTopbarStatusProvider
            key={bookingRouteMatch?.bookingId ?? 'dashboard-shell'}
            initialTopbarBadge={initialTopbarBadge}
          >
            <DashboardShell
              tenantName={shell.tenantName}
              tenantSlug={shell.tenantSlug}
              userName={shell.userName}
              role={shell.role}
              leadFormEnabled={shell.leadFormEnabled}
              lockedFeatures={shell.lockedFeatures}
            >
              <FeatureGate
                feature={shell.routeFeature}
                lockedFeatures={shell.lockedFeatures}
                canBuy={shell.role === 'MANAGER'}
                talkToUsHref={getTalkToUsHref()}
              >
                {children}
              </FeatureGate>
            </DashboardShell>
          </DashboardTopbarStatusProvider>
        </TenantProvider>
      </FormattingProvider>
    </LocaleProvider>
  );
}
