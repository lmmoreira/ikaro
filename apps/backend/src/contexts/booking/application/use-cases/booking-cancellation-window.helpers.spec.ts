import { BookingBuilder, BookingLineBuilder } from '../../../../test/builders/booking/index';
import { ServiceBuilder } from '../../../../test/builders/booking/service.builder';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import { BookingStatus } from '../../domain/booking.aggregate';
import { Service } from '../../domain/service.aggregate';
import {
  loadCancellationWindowOverrides,
  resolveEffectiveCancellationWindowHours,
} from './booking-cancellation-window.helpers';

const TENANT_A = '10000000-0000-4000-8000-000000000801';
const TENANT_B = '10000000-0000-4000-8000-000000000802';
const TENANT_DEFAULT = 48;

function service(override: number | null, tenantId = TENANT_A): Service {
  return new ServiceBuilder()
    .withTenantId(tenantId)
    .withBookingPolicy({ cancellationWindowHoursOverride: override })
    .build();
}

function bookingOf(services: Service[], status = BookingStatus.APPROVED) {
  return new BookingBuilder()
    .withTenantId(TENANT_A)
    .withStatus(status)
    .withLines(services.map((s) => new BookingLineBuilder().withServiceId(s.id).build()))
    .build();
}

function overridesOf(...services: Service[]): Map<string, number | null> {
  return new Map(services.map((s) => [s.id, s.bookingPolicy.cancellationWindowHoursOverride]));
}

describe('resolveEffectiveCancellationWindowHours', () => {
  it.each<[string, Array<number | null>, number]>([
    ['uses the service override when set', [2], 2],
    ['inherits the tenant default when the override is null', [null], TENANT_DEFAULT],
    ['keeps an override of 0 (not treated as unset)', [0], 0],
    ['takes the larger override across a multi-service booking', [12, 72], 72],
    [
      'counts an inheriting line at the tenant default (unlike the reschedule rule)',
      [2, null],
      TENANT_DEFAULT,
    ],
  ])('%s', (_name, overrides, expected) => {
    const services = overrides.map((o) => service(o));

    expect(
      resolveEffectiveCancellationWindowHours(
        bookingOf(services),
        overridesOf(...services),
        TENANT_DEFAULT,
      ),
    ).toBe(expected);
  });

  it('counts a line whose service is not in the map at the tenant default', () => {
    const known = service(2);
    const missing = service(720);

    expect(
      resolveEffectiveCancellationWindowHours(
        bookingOf([known, missing]),
        overridesOf(known),
        TENANT_DEFAULT,
      ),
    ).toBe(TENANT_DEFAULT);
  });

  it('falls back to the tenant default for a booking with no lines', () => {
    const booking = new BookingBuilder().withTenantId(TENANT_A).withLines([]).build();

    expect(resolveEffectiveCancellationWindowHours(booking, new Map(), TENANT_DEFAULT)).toBe(
      TENANT_DEFAULT,
    );
  });
});

describe('loadCancellationWindowOverrides', () => {
  it('reads the overrides of APPROVED bookings only, with one narrow call', async () => {
    const repo = new InMemoryServiceRepository();
    const approvedService = service(2);
    const pendingService = service(5);
    await repo.save(approvedService);
    await repo.save(pendingService);
    const findOverrides = jest.spyOn(repo, 'findCancellationWindowOverrides');

    const result = await loadCancellationWindowOverrides(repo, TENANT_A, [
      bookingOf([approvedService]),
      bookingOf([pendingService], BookingStatus.PENDING),
    ]);

    expect(findOverrides).toHaveBeenCalledTimes(1);
    expect(findOverrides).toHaveBeenCalledWith([approvedService.id], TENANT_A);
    expect(result).toEqual(new Map([[approvedService.id, 2]]));
  });

  it('does not query at all when no booking is APPROVED', async () => {
    const repo = new InMemoryServiceRepository();
    const findOverrides = jest.spyOn(repo, 'findCancellationWindowOverrides');

    const result = await loadCancellationWindowOverrides(repo, TENANT_A, [
      bookingOf([service(2)], BookingStatus.PENDING),
    ]);

    expect(findOverrides).not.toHaveBeenCalled();
    expect(result.size).toBe(0);
  });

  it("does not return another tenant's override", async () => {
    const repo = new InMemoryServiceRepository();
    const foreign = service(720, TENANT_B);
    await repo.save(foreign);

    const result = await loadCancellationWindowOverrides(repo, TENANT_A, [bookingOf([foreign])]);

    expect(result.size).toBe(0);
  });
});
