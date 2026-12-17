import { ServiceBuilder } from '../../../../test/builders/booking/service.builder';
import { ResourceType } from '../../domain/resource.types';
import { ServicePublicProfile } from '../../domain/service-public-profile.vo';
import { resolveBookingPolicyResult, toServiceResult } from './service-result.mapper';

const TENANT_WINDOW = { minBookingAdvanceHours: 2, maxBookingAdvanceDays: 90 };

describe('resolveBookingPolicyResult', () => {
  it('carries the tenant window when the service sets no override', () => {
    const service = new ServiceBuilder().build();

    expect(resolveBookingPolicyResult(service, false, TENANT_WINDOW)).toMatchObject({
      effectiveMinBookingAdvanceHours: 2,
      effectiveMaxBookingAdvanceDays: 90,
    });
  });

  it('narrows the window to a tighter service override', () => {
    const service = new ServiceBuilder()
      .withBookingPolicy({ minBookingAdvanceHoursOverride: 24, maxBookingAdvanceDaysOverride: 30 })
      .build();

    expect(resolveBookingPolicyResult(service, false, TENANT_WINDOW)).toMatchObject({
      effectiveMinBookingAdvanceHours: 24,
      effectiveMaxBookingAdvanceDays: 30,
    });
  });

  it('clamps a stale override that is looser than the tenant window', () => {
    const service = new ServiceBuilder()
      .withBookingPolicy({ minBookingAdvanceHoursOverride: 0, maxBookingAdvanceDaysOverride: 365 })
      .build();

    expect(resolveBookingPolicyResult(service, false, TENANT_WINDOW)).toMatchObject({
      effectiveMinBookingAdvanceHours: 2,
      effectiveMaxBookingAdvanceDays: 90,
    });
  });

  it('keeps the raw overrides and still resolves the inherited approval mode', () => {
    const service = new ServiceBuilder()
      .withBookingPolicy({ maxBookingAdvanceDaysOverride: 30 })
      .build();

    expect(resolveBookingPolicyResult(service, true, TENANT_WINDOW)).toMatchObject({
      maxBookingAdvanceDaysOverride: 30,
      defaultApprovalMode: 'AUTO_CONFIRM',
    });
  });
});

describe('toServiceResult', () => {
  it('puts the effective window on the result policy', () => {
    const service = new ServiceBuilder()
      .withBookingPolicy({ maxBookingAdvanceDaysOverride: 14 })
      .build();

    expect(
      toServiceResult(service, 'pt-BR', false, TENANT_WINDOW, 60, (path) => path).bookingPolicy,
    ).toMatchObject({
      effectiveMinBookingAdvanceHours: 2,
      effectiveMaxBookingAdvanceDays: 14,
    });
  });

  describe('public profile', () => {
    const resolveUrl = (path: string) => `https://img.example.test/${path}`;

    it('resolves the stored image paths through the given callback', () => {
      const path = 'tenants/t1/hotsite/service-profile/u1/cover.webp';
      const service = new ServiceBuilder()
        .withPublicProfile(ServicePublicProfile.create({ coverImageUrl: path }))
        .build();

      const result = toServiceResult(service, 'pt-BR', false, TENANT_WINDOW, 60, resolveUrl);

      expect(result.publicProfile?.coverImageUrl).toBe(resolveUrl(path));
    });

    it('keeps a service without a profile at null', () => {
      const result = toServiceResult(
        new ServiceBuilder().build(),
        'pt-BR',
        false,
        TENANT_WINDOW,
        60,
        resolveUrl,
      );

      expect(result.publicProfile).toBeNull();
    });
  });
});

describe('toServiceResult requirement identity (TD72)', () => {
  it('returns the id and label of every flat requirement', () => {
    const service = new ServiceBuilder().build();
    service.setResourceRequirements(
      [{ type: ResourceType.STAFF, selectionMode: 'AUTO_ANY', label: 'Photographer' }],
      new Map([[ResourceType.STAFF, new Set(['staff-1'])]]),
    );

    const [requirement] = toServiceResult(
      service,
      'pt-BR',
      false,
      TENANT_WINDOW,
      60,
      (path) => path,
    ).resourceRequirements;

    expect(requirement).toMatchObject({
      id: service.resourceRequirements[0].id,
      label: 'Photographer',
    });
  });

  it('returns the id of every leg and of its nested requirements', () => {
    const service = new ServiceBuilder().build();
    const leg = (legIndex: number) => ({
      legIndex,
      name: `Etapa ${legIndex}`,
      durationMinutes: 20,
      resourceRequirements: [{ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' as const }],
    });
    service.setLegs([leg(0), leg(1)], new Map([[ResourceType.ROOM, new Set(['room-1'])]]));

    const { legs } = toServiceResult(service, 'pt-BR', false, TENANT_WINDOW, 60, (path) => path);

    expect(legs!.map((l) => l.id)).toEqual(service.legs!.map((l) => l.id));
    expect(legs![0].resourceRequirements[0]).toMatchObject({
      id: service.legs![0].resourceRequirements[0].id,
      label: null,
    });
  });
});
