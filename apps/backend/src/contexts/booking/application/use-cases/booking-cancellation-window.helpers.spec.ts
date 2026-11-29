import { BookingBuilder, BookingLineBuilder } from '../../../../test/builders/booking/index';
import { ServiceBuilder } from '../../../../test/builders/booking/service.builder';
import { InMemoryServiceRepository } from '../../../../test/repositories/booking/in-memory-service.repository';
import { BookingStatus } from '../../domain/booking.aggregate';
import { Service } from '../../domain/service.aggregate';
import {
  loadCancellationWindowServices,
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

function mapOf(...services: Service[]): Map<string, Service> {
  return new Map(services.map((s) => [s.id, s]));
}

describe('resolveEffectiveCancellationWindowHours', () => {
  it('uses the service override when set', () => {
    const s = service(2);

    expect(resolveEffectiveCancellationWindowHours(bookingOf([s]), mapOf(s), TENANT_DEFAULT)).toBe(
      2,
    );
  });

  it('inherits the tenant default when the override is null', () => {
    const s = service(null);

    expect(resolveEffectiveCancellationWindowHours(bookingOf([s]), mapOf(s), TENANT_DEFAULT)).toBe(
      TENANT_DEFAULT,
    );
  });

  it('keeps an override of 0 (not treated as unset)', () => {
    const s = service(0);

    expect(resolveEffectiveCancellationWindowHours(bookingOf([s]), mapOf(s), TENANT_DEFAULT)).toBe(
      0,
    );
  });

  it('takes the larger override across a multi-service booking', () => {
    const a = service(12);
    const b = service(72);

    expect(
      resolveEffectiveCancellationWindowHours(bookingOf([a, b]), mapOf(a, b), TENANT_DEFAULT),
    ).toBe(72);
  });

  it('counts an inheriting line at the tenant default (unlike the reschedule rule)', () => {
    const a = service(2);
    const b = service(null);

    expect(
      resolveEffectiveCancellationWindowHours(bookingOf([a, b]), mapOf(a, b), TENANT_DEFAULT),
    ).toBe(TENANT_DEFAULT);
  });

  it('counts a line whose service is not in the map at the tenant default', () => {
    const a = service(2);
    const missing = service(720);

    expect(
      resolveEffectiveCancellationWindowHours(bookingOf([a, missing]), mapOf(a), TENANT_DEFAULT),
    ).toBe(TENANT_DEFAULT);
  });

  it('falls back to the tenant default for a booking with no lines', () => {
    const booking = new BookingBuilder().withTenantId(TENANT_A).withLines([]).build();

    expect(resolveEffectiveCancellationWindowHours(booking, new Map(), TENANT_DEFAULT)).toBe(
      TENANT_DEFAULT,
    );
  });
});

describe('loadCancellationWindowServices', () => {
  it('reads the services of APPROVED bookings only, with one findByIds call', async () => {
    const repo = new InMemoryServiceRepository();
    const approvedService = service(2);
    const pendingService = service(5);
    await repo.save(approvedService);
    await repo.save(pendingService);
    const findByIds = jest.spyOn(repo, 'findByIds');

    const result = await loadCancellationWindowServices(repo, TENANT_A, [
      bookingOf([approvedService]),
      bookingOf([pendingService], BookingStatus.PENDING),
    ]);

    expect(findByIds).toHaveBeenCalledTimes(1);
    expect(findByIds).toHaveBeenCalledWith([approvedService.id], TENANT_A);
    expect([...result.keys()]).toEqual([approvedService.id]);
  });

  it('does not query at all when no booking is APPROVED', async () => {
    const repo = new InMemoryServiceRepository();
    const findByIds = jest.spyOn(repo, 'findByIds');

    const result = await loadCancellationWindowServices(repo, TENANT_A, [
      bookingOf([service(2)], BookingStatus.PENDING),
    ]);

    expect(findByIds).not.toHaveBeenCalled();
    expect(result.size).toBe(0);
  });

  it("does not return another tenant's service", async () => {
    const repo = new InMemoryServiceRepository();
    const foreign = service(720, TENANT_B);
    await repo.save(foreign);

    const result = await loadCancellationWindowServices(repo, TENANT_A, [bookingOf([foreign])]);

    expect(result.size).toBe(0);
  });
});
