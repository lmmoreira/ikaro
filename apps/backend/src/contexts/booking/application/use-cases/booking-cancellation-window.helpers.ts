import { Booking, BookingStatus } from '../../domain/booking.aggregate';
import { IServiceRepository } from '../ports/service-repository.port';

// UC-007 / UC-055 — the notice a customer's own cancellation of an APPROVED booking needs.
// Per line the window is Service.cancellationWindowHoursOverride ?? the tenant default (`??`, so an
// override of 0 means "cancellable until the start", same as a tenant 0); the booking takes the
// LARGEST window across its lines (strictest notice), an inheriting line counting at the tenant
// default. A line whose service is not in the map also counts at the tenant default.
// Deliberately not the reschedule rule (resolveEffectiveRescheduleWindowHours): that one ignores an
// inheriting line, so [2h override, inheriting] resolves to 2h there, which would let the
// inheriting service be cancelled far later than the tenant's own rule allows.
export function resolveEffectiveCancellationWindowHours(
  booking: Booking,
  overrides: ReadonlyMap<string, number | null>,
  tenantDefaultHours: number,
): number {
  const windows = booking.lines.map((line) => overrides.get(line.serviceId) ?? tenantDefaultHours);
  return windows.length > 0 ? Math.max(...windows) : tenantDefaultHours;
}

// Only an APPROVED booking has a cancellation window (cancellableUntil is null for every other
// status and PENDING / INFO_REQUESTED are never time-restricted), so only those bookings' services
// are read: one narrow query for the whole page, none when no booking needs it.
export async function loadCancellationWindowOverrides(
  serviceRepo: IServiceRepository,
  tenantId: string,
  bookings: readonly Booking[],
): Promise<Map<string, number | null>> {
  const serviceIds = new Set<string>();
  for (const booking of bookings) {
    if (booking.status !== BookingStatus.APPROVED) continue;
    for (const line of booking.lines) serviceIds.add(line.serviceId);
  }
  if (serviceIds.size === 0) return new Map();
  return serviceRepo.findCancellationWindowOverrides([...serviceIds], tenantId);
}
