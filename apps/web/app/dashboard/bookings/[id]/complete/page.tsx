import { MarkCompleteBookingPage } from '@/features/booking/components/dashboard/bookings/mark-complete/MarkCompleteBookingPage';
import { getAccessToken } from '@/features/auth/get-access-token';
import { bookingActionHrefs } from '@/features/booking/model/booking-navigation';
import { fetchTenantSettings } from '@/features/platform/api/tenant-settings.server';
import { loadBookingDetailRouteData } from '@/shells/dashboard/model/booking-route.server';

interface BookingCompleteRouteProps {
  readonly params: Promise<{ id: string }>;
  readonly searchParams: Promise<{ returnTo?: string }>;
}

export default async function BookingCompleteRoute({
  params,
  searchParams,
}: BookingCompleteRouteProps): Promise<React.JSX.Element> {
  const { id } = await params;
  const { returnTo } = await searchParams;
  const token = await getAccessToken();
  const [routeData, tenantSettings] = await Promise.all([
    loadBookingDetailRouteData(token, id),
    fetchTenantSettings(token),
  ]);
  const { booking, tenantSlug } = routeData;
  const { backHref, agendaHref } = bookingActionHrefs(id, returnTo);

  return (
    <MarkCompleteBookingPage
      booking={booking}
      tenantSlug={tenantSlug}
      backHref={backHref}
      agendaHref={agendaHref}
      pointsPerCurrencyUnit={tenantSettings.settings.loyalty.pointsPerCurrencyUnit}
    />
  );
}
