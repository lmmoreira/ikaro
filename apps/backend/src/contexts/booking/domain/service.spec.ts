import { BookingErrorCode } from '@ikaro/types/protocol/errors';
import { Money } from '../../../shared/value-objects/money';
import { ServiceBuilder } from '../../../test/builders/booking/index';
import { ClassResourceSlot } from './class-resource-slot';
import {
  BookingDomainError,
  BookingServiceBookingConfigModelMismatchError,
  BookingServiceBookingModelImmutableError,
  BookingServiceBookingModelMismatchError,
  BookingServiceHasLegsError,
  BookingServiceLegsCustomDurationConflictError,
  BookingServiceLegsTooFewError,
  BookingServiceResourceTypeUnavailableError,
  ClassResourceSlotBookingModelMismatchError,
  ClassResourceSlotDuplicateTypeError,
  ClassResourceSlotResourceNotActiveError,
  ResourceRequirementInvalidError,
  ResourceRequirementSetInvalidError,
  ServiceBookingPolicyInvalidError,
  ServiceBufferAfterMinutesInvalidError,
  ServiceDeactivatedError,
  ServiceDurationPolicyRequiresPricingError,
  ServiceLegInvalidError,
} from './errors/booking-domain.error';
import { defaultServiceBookingPolicyProps, ServiceBookingPolicyProps } from './service.types';
import { ActiveResourceIdsByType } from './resource-requirement-availability';
import { CreateResourceRequirementProps, ResourceRequirement } from './resource-requirement';
import { ResourceType } from './resource.types';
import { Service } from './service.aggregate';
import { ServiceLegInput } from './service-requirement-identity';

// The aggregate setters take inputs (no id), the shape an API request has: the aggregate decides
// which stored requirement or leg a input is, so these helpers must not mint an id.
function requirement(type: ResourceType = ResourceType.STAFF): CreateResourceRequirementProps {
  return { type, selectionMode: 'CUSTOMER_CHOICE' };
}

function leg(legIndex: number, type: ResourceType = ResourceType.ROOM): ServiceLegInput {
  return {
    legIndex,
    name: `Etapa ${legIndex}`,
    durationMinutes: 20,
    resourceRequirements: [{ type, selectionMode: 'AUTO_ANY' }],
    transitionGapAfterMinutes: 5,
  };
}

// Builds the "every active resource id per type" map setResourceRequirements()/setLegs() expect.
// None of these tests exercise resourcePoolIds, so a single placeholder id per type is enough.
function activeIds(...types: ResourceType[]): ActiveResourceIdsByType {
  return new Map(types.map((type) => [type, new Set(['resource-1'])]));
}

// Two active resources of a type, so two requirements of that type can both be filled.
function twoActiveIds(...types: ResourceType[]): ActiveResourceIdsByType {
  return new Map(types.map((type) => [type, new Set(['resource-1', 'resource-2'])]));
}

function policy(overrides: Partial<ServiceBookingPolicyProps> = {}): ServiceBookingPolicyProps {
  return { ...defaultServiceBookingPolicyProps(), ...overrides };
}

function policyErrorOf(candidate: ServiceBookingPolicyProps): unknown {
  const service = new ServiceBuilder().withTenantId(TENANT).build();
  try {
    service.setBookingPolicy(candidate);
  } catch (err) {
    return err;
  }
  throw new Error('expected setBookingPolicy to throw');
}

const TENANT = 'tenant-abc';
const PRICE = Money.from(150, 'BRL');
const DURATION = 60;
const POINTS = 10;

describe('Service', () => {
  describe('create()', () => {
    it('creates an active service with correct properties', () => {
      const service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withName('Lavagem Completa')
        .withPrice(PRICE)
        .withDurationMinutes(DURATION)
        .withLoyaltyPointsValue(POINTS)
        .withDescription('Descrição')
        .build();

      expect(service.id).toBeDefined();
      expect(service.tenantId).toBe(TENANT);
      expect(service.name).toBe('Lavagem Completa');
      expect(service.description).toBe('Descrição');
      expect(service.price).toBeInstanceOf(Money);
      expect(service.price.amount.toNumber()).toBe(150);
      expect(service.durationMinutes).toBe(60);
      expect(service.loyaltyPointsValue).toBe(10);
      expect(service.requiresPickupAddress).toBe(false);
      expect(service.isActive).toBe(true);
      expect(service.createdAt).toBeInstanceOf(Date);
      expect(service.updatedAt).toBeInstanceOf(Date);
    });

    it('defaults requiresPickupAddress to false when omitted', () => {
      const service = Service.create({
        tenantId: TENANT,
        name: 'Lavagem',
        price: PRICE,
        durationMinutes: DURATION,
        loyaltyPointsValue: POINTS,
      });
      expect(service.requiresPickupAddress).toBe(false);
    });

    it('defaults description to null when omitted', () => {
      const service = Service.create({
        tenantId: TENANT,
        name: 'Lavagem',
        price: PRICE,
        durationMinutes: DURATION,
        loyaltyPointsValue: POINTS,
      });
      expect(service.description).toBeNull();
    });

    it('trims whitespace from name', () => {
      const service = Service.create({
        tenantId: TENANT,
        name: '  Lavagem Completa  ',
        price: PRICE,
        durationMinutes: DURATION,
        loyaltyPointsValue: POINTS,
      });
      expect(service.name).toBe('Lavagem Completa');
    });

    it('price.format() returns pt-BR formatted string', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).withPrice(PRICE).build();
      expect(service.price.format('pt-BR')).toBe('R$\u00A0150,00');
    });

    it('stores no domain events on creation', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      expect(service.clearDomainEvents()).toHaveLength(0);
    });

    it('throws when tenantId is empty', () => {
      expect(() =>
        Service.create({
          tenantId: '',
          name: 'Lavagem',
          price: PRICE,
          durationMinutes: DURATION,
          loyaltyPointsValue: POINTS,
        }),
      ).toThrow(BookingDomainError);
    });

    it('throws when name is empty', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: '',
          price: PRICE,
          durationMinutes: DURATION,
          loyaltyPointsValue: POINTS,
        }),
      ).toThrow(BookingDomainError);
    });

    it('throws when name is whitespace-only', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: '   ',
          price: PRICE,
          durationMinutes: DURATION,
          loyaltyPointsValue: POINTS,
        }),
      ).toThrow(BookingDomainError);
    });

    it('throws when price amount is zero', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: 'Lavagem',
          price: Money.from(0, 'BRL'),
          durationMinutes: DURATION,
          loyaltyPointsValue: POINTS,
        }),
      ).toThrow(BookingDomainError);
    });

    it('throws when price amount is negative', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: 'Lavagem',
          price: Money.from(-10, 'BRL'),
          durationMinutes: DURATION,
          loyaltyPointsValue: POINTS,
        }),
      ).toThrow(BookingDomainError);
    });

    it('throws when durationMinutes is zero', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: 'Lavagem',
          price: PRICE,
          durationMinutes: 0,
          loyaltyPointsValue: POINTS,
        }),
      ).toThrow(BookingDomainError);
    });

    it('throws when durationMinutes is negative', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: 'Lavagem',
          price: PRICE,
          durationMinutes: -5,
          loyaltyPointsValue: POINTS,
        }),
      ).toThrow(BookingDomainError);
    });

    it('throws when loyaltyPointsValue is negative', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: 'Lavagem',
          price: PRICE,
          durationMinutes: DURATION,
          loyaltyPointsValue: -1,
        }),
      ).toThrow(BookingDomainError);
    });

    it('allows loyaltyPointsValue of zero', () => {
      const service = Service.create({
        tenantId: TENANT,
        name: 'Lavagem',
        price: PRICE,
        durationMinutes: DURATION,
        loyaltyPointsValue: 0,
      });
      expect(service.loyaltyPointsValue).toBe(0);
    });

    it('rejects classResourceSlots listing the same type more than once (round-trip integrity — type is the persistence grouping key)', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: 'Yoga',
          price: PRICE,
          durationMinutes: DURATION,
          loyaltyPointsValue: POINTS,
          bookingModel: 'SESSION',
          classResourceSlots: [
            ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['r-1'] }),
            ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['r-2'] }),
          ],
        }),
      ).toThrow(ClassResourceSlotDuplicateTypeError);
    });

    it('accepts classResourceSlots with distinct types, each an active resource of the matching type', () => {
      const service = Service.create({
        tenantId: TENANT,
        name: 'Yoga',
        price: PRICE,
        durationMinutes: DURATION,
        loyaltyPointsValue: POINTS,
        bookingModel: 'SESSION',
        classResourceSlots: [
          ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['r-1'] }),
          ClassResourceSlot.create({ type: ResourceType.STAFF, eligibleResourceIds: ['r-2'] }),
        ],
        activeResourceIdsByType: new Map([
          [ResourceType.ROOM, new Set(['r-1'])],
          [ResourceType.STAFF, new Set(['r-2'])],
        ]),
      });
      expect(service.classResourceSlots).toHaveLength(2);
    });

    it('rejects a classResourceSlots type with no active resources', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: 'Yoga',
          price: PRICE,
          durationMinutes: DURATION,
          loyaltyPointsValue: POINTS,
          bookingModel: 'SESSION',
          classResourceSlots: [
            ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['r-1'] }),
          ],
        }),
      ).toThrow(BookingServiceResourceTypeUnavailableError);
    });

    it('rejects a classResourceSlots eligibleResourceIds entry that is not an active resource', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: 'Yoga',
          price: PRICE,
          durationMinutes: DURATION,
          loyaltyPointsValue: POINTS,
          bookingModel: 'SESSION',
          classResourceSlots: [
            ClassResourceSlot.create({
              type: ResourceType.ROOM,
              eligibleResourceIds: ['not-active'],
            }),
          ],
          activeResourceIdsByType: new Map([[ResourceType.ROOM, new Set(['r-1'])]]),
        }),
      ).toThrow(ClassResourceSlotResourceNotActiveError);
    });

    it('allows creating a SESSION service with an empty classResourceSlots pool (deferred to the M24 Turmas module)', () => {
      const service = Service.create({
        tenantId: TENANT,
        name: 'Yoga',
        price: PRICE,
        durationMinutes: DURATION,
        loyaltyPointsValue: POINTS,
        bookingModel: 'SESSION',
      });
      expect(service.classResourceSlots).toEqual([]);
      expect(service.bufferAfterMinutes).toBeNull();
    });

    it('creates an APPOINTMENT service with a null buffer — it inherits the tenant, nothing is snapshotted (TD51-S00)', () => {
      const service = Service.create({
        tenantId: TENANT,
        name: 'Lavagem',
        price: PRICE,
        durationMinutes: DURATION,
        loyaltyPointsValue: POINTS,
      });
      expect(service.bufferAfterMinutes).toBeNull();
    });

    it('rejects creating a non-SESSION service with classResourceSlots supplied', () => {
      expect(() =>
        Service.create({
          tenantId: TENANT,
          name: 'Lavagem',
          price: PRICE,
          durationMinutes: DURATION,
          loyaltyPointsValue: POINTS,
          classResourceSlots: [
            ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['r-1'] }),
          ],
          activeResourceIdsByType: new Map([[ResourceType.ROOM, new Set(['r-1'])]]),
        }),
      ).toThrow(ClassResourceSlotBookingModelMismatchError);
    });
  });

  describe('reconstitute()', () => {
    it('reconstructs aggregate without validation', () => {
      const now = new Date();
      const service = Service.reconstitute({
        id: 'some-id',
        tenantId: TENANT,
        name: 'Lavagem',
        description: null,
        price: PRICE,
        durationMinutes: 30,
        loyaltyPointsValue: 5,
        requiresPickupAddress: true,
        isActive: false,
        createdAt: now,
        updatedAt: now,
        bookingModel: 'APPOINTMENT',
        resourceRequirements: [],
        bufferAfterMinutes: 60,
        legs: null,
        classResourceSlots: null,
        bookingPolicy: defaultServiceBookingPolicyProps(),
        publicPagePublished: false,
        publicSlug: null,
        publicProfile: null,
      });
      expect(service.id).toBe('some-id');
      expect(service.isActive).toBe(false);
      expect(service.requiresPickupAddress).toBe(true);
    });
  });

  describe('update()', () => {
    let service: Service;

    beforeEach(() => {
      service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withName('Lavagem Completa')
        .withPrice(PRICE)
        .withDurationMinutes(DURATION)
        .withLoyaltyPointsValue(POINTS)
        .withDescription('Descrição')
        .build();
    });

    it("keeps a legged service's durationMinutes equal to its legs span, ignoring the caller's value", () => {
      const legged = new ServiceBuilder()
        .withTenantId(TENANT)
        .withDurationMinutes(DURATION)
        .build();
      legged.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));

      legged.update('Jornada Renomeada', null, PRICE, 999, POINTS, false);

      expect(legged.name).toBe('Jornada Renomeada');
      expect(legged.durationMinutes).toBe(45);
    });

    it('updates all mutable fields', () => {
      const newPrice = Money.from(200, 'BRL');
      service.update('Lavagem Premium', 'Nova desc', newPrice, 90, 20, true);
      expect(service.name).toBe('Lavagem Premium');
      expect(service.description).toBe('Nova desc');
      expect(service.price.amount.toNumber()).toBe(200);
      expect(service.durationMinutes).toBe(90);
      expect(service.loyaltyPointsValue).toBe(20);
      expect(service.requiresPickupAddress).toBe(true);
    });

    it('updates updatedAt timestamp', () => {
      const before = service.updatedAt;
      service.update('Novo Nome', null, PRICE, DURATION, POINTS, false);
      expect(service.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    });

    it('accepts null description to clear it', () => {
      service.update('Lavagem', null, PRICE, DURATION, POINTS, false);
      expect(service.description).toBeNull();
    });

    it('throws ServiceDeactivatedError when service is inactive', () => {
      service.deactivate();
      expect(() => service.update('Novo Nome', null, PRICE, DURATION, POINTS, false)).toThrow(
        ServiceDeactivatedError,
      );
    });

    it('throws when updated name is empty', () => {
      expect(() => service.update('', null, PRICE, DURATION, POINTS, false)).toThrow(
        BookingDomainError,
      );
    });

    it('throws when updated price is zero', () => {
      expect(() =>
        service.update('Lavagem', null, Money.from(0, 'BRL'), DURATION, POINTS, false),
      ).toThrow(BookingDomainError);
    });

    it('throws when updated durationMinutes is zero', () => {
      expect(() => service.update('Lavagem', null, PRICE, 0, POINTS, false)).toThrow(
        BookingDomainError,
      );
    });

    it('throws when updated loyaltyPointsValue is negative', () => {
      expect(() => service.update('Lavagem', null, PRICE, DURATION, -1, false)).toThrow(
        BookingDomainError,
      );
    });
  });

  describe('deactivate()', () => {
    let service: Service;

    beforeEach(() => {
      service = new ServiceBuilder().withTenantId(TENANT).build();
    });

    it('sets isActive to false', () => {
      service.deactivate();
      expect(service.isActive).toBe(false);
    });

    it('updates updatedAt timestamp', () => {
      const before = service.updatedAt;
      service.deactivate();
      expect(service.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    });

    it('does not emit domain events', () => {
      service.deactivate();
      expect(service.clearDomainEvents()).toHaveLength(0);
    });
  });

  describe('setResourceRequirements()', () => {
    let service: Service;

    beforeEach(() => {
      service = new ServiceBuilder().withTenantId(TENANT).build();
    });

    it('sets a single flat resource requirement', () => {
      service.setResourceRequirements(
        [requirement(ResourceType.STAFF)],
        activeIds(ResourceType.STAFF),
      );
      expect(service.resourceRequirements).toHaveLength(1);
      expect(service.resourceRequirements[0].type).toBe(ResourceType.STAFF);
    });

    it('sets a bundle of 2+ requirements', () => {
      service.setResourceRequirements(
        [requirement(ResourceType.STAFF), requirement(ResourceType.EQUIPMENT)],
        activeIds(ResourceType.STAFF, ResourceType.EQUIPMENT),
      );
      expect(service.resourceRequirements).toHaveLength(2);
    });

    it('rejects a single resource requirement referencing a type with no active resources (UC-050 A1)', () => {
      expect(() =>
        service.setResourceRequirements([requirement(ResourceType.EQUIPMENT)], activeIds()),
      ).toThrow(BookingServiceResourceTypeUnavailableError);
    });

    it('rejects a bundle referencing a resource type with no active resources (UC-051)', () => {
      expect(() =>
        service.setResourceRequirements(
          [requirement(ResourceType.STAFF), requirement(ResourceType.EQUIPMENT)],
          activeIds(ResourceType.STAFF),
        ),
      ).toThrow(BookingServiceResourceTypeUnavailableError);
    });

    it('rejects when the service currently has legs (UC-050 A2)', () => {
      service.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));
      expect(() =>
        service.setResourceRequirements(
          [requirement(ResourceType.STAFF)],
          activeIds(ResourceType.STAFF),
        ),
      ).toThrow(BookingServiceHasLegsError);
    });

    it('rejects when the service is a SESSION (mutual exclusivity with classResourceSlots)', () => {
      const sessionService = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('SESSION')
        .withResourceRequirements([])
        .withBufferAfterMinutes(null)
        .withClassResourceSlots([])
        .build();
      expect(() =>
        sessionService.setResourceRequirements(
          [requirement(ResourceType.STAFF)],
          activeIds(ResourceType.STAFF),
        ),
      ).toThrow(BookingServiceBookingModelMismatchError);
    });

    it('rejects a repeated resource type whose requirements have no labels (TD72)', () => {
      expect(() =>
        service.setResourceRequirements(
          [requirement(ResourceType.STAFF), requirement(ResourceType.STAFF)],
          twoActiveIds(ResourceType.STAFF),
        ),
      ).toThrow(ResourceRequirementSetInvalidError);
    });

    it('accepts two labelled requirements of one type and keeps both ids on a second save (TD72)', () => {
      const labelled = [
        { ...requirement(ResourceType.EQUIPMENT), label: 'Lighting kit' },
        { ...requirement(ResourceType.EQUIPMENT), label: 'Camera' },
      ];
      service.setResourceRequirements(labelled, twoActiveIds(ResourceType.EQUIPMENT));
      const ids = service.resourceRequirements.map((r) => r.id);

      service.setResourceRequirements(
        labelled.map((item, index) => ({ ...item, id: ids[index] })),
        twoActiveIds(ResourceType.EQUIPMENT),
      );

      expect(service.resourceRequirements.map((r) => r.id)).toEqual(ids);
    });

    it('keeps the requirement ids when the same requirements are set again, and mints one for a new type (TD72)', () => {
      service.setResourceRequirements(
        [requirement(ResourceType.STAFF)],
        activeIds(ResourceType.STAFF),
      );
      const [staffId] = service.resourceRequirements.map((r) => r.id);

      service.setResourceRequirements(
        [
          { ...requirement(ResourceType.STAFF), selectionMode: 'AUTO_ANY' },
          requirement(ResourceType.EQUIPMENT),
        ],
        activeIds(ResourceType.STAFF, ResourceType.EQUIPMENT),
      );

      expect(service.resourceRequirements[0].id).toBe(staffId);
      expect(service.resourceRequirements[1].id).not.toBe(staffId);
    });

    it('rejects a requirement id the service does not hold (TD72)', () => {
      expect(() =>
        service.setResourceRequirements(
          [{ ...requirement(ResourceType.STAFF), id: 'foreign-id' }],
          activeIds(ResourceType.STAFF),
        ),
      ).toThrow(ResourceRequirementInvalidError);
    });

    it('rejects a resourcePoolIds entry that is not an active resource of the matching type', () => {
      const withPool: CreateResourceRequirementProps = {
        type: ResourceType.STAFF,
        selectionMode: 'CUSTOMER_CHOICE',
        resourcePoolIds: ['not-active-id'],
      };
      expect(() =>
        service.setResourceRequirements([withPool], activeIds(ResourceType.STAFF)),
      ).toThrow(ResourceRequirementInvalidError);
    });
  });

  describe('setLegs()', () => {
    let service: Service;

    beforeEach(() => {
      service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withResourceRequirements([ResourceRequirement.create(requirement(ResourceType.STAFF))])
        .withBufferAfterMinutes(30)
        .build();
    });

    it('rejects legs on a service whose durationPolicy is CUSTOMER_SELECTED (a legged service has a fixed length)', () => {
      const customDuration = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingPolicy({
          durationPolicy: 'CUSTOMER_SELECTED',
          durationMinMinutes: 30,
          durationMaxMinutes: 120,
          durationIncrementMinutes: 30,
          pricingPolicy: 'PER_TIME_INCREMENT',
          pricingIncrementMinutes: 30,
          pricePerIncrementAmount: 10,
        })
        .build();

      expect(() => customDuration.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM))).toThrow(
        BookingServiceLegsCustomDurationConflictError,
      );
      expect(customDuration.legs).toBeNull();
    });

    it('persists the legs span as the service durationMinutes (every booking line and the line cursor read it)', () => {
      service.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));
      // 20 + 20 + 5 (leg 0's gap only)
      expect(service.durationMinutes).toBe(45);
    });

    it('clears resourceRequirements and bufferAfterMinutes when legs is set (mutual exclusivity)', () => {
      service.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));
      expect(service.resourceRequirements).toEqual([]);
      expect(service.bufferAfterMinutes).toBeNull();
      expect(service.legs).toHaveLength(2);
    });

    it('rejects fewer than 2 legs (UC-052 A1)', () => {
      expect(() => service.setLegs([leg(0)], activeIds(ResourceType.ROOM))).toThrow(
        BookingServiceLegsTooFewError,
      );
    });

    it('rejects a leg referencing a resource type with no active resources', () => {
      expect(() => service.setLegs([leg(0), leg(1)], activeIds())).toThrow(
        BookingServiceResourceTypeUnavailableError,
      );
    });

    it('returns the total span: sum(durations) + sum(gaps except the last leg)', () => {
      const totalSpan = service.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));
      // 20 + 20 (durations) + 5 (leg 0's gap only — the last leg's gap never applies)
      expect(totalSpan).toBe(45);
    });

    it('orders legs by legIndex regardless of submission order — both the stored legs and the returned span reflect itinerary order, not array order', () => {
      // legIndex 1 submitted first, legIndex 0 second.
      const totalSpan = service.setLegs([leg(1), leg(0)], activeIds(ResourceType.ROOM));
      // Same 45 as the sorted-submission case above — legIndex 1's gap (the itinerary's last
      // leg) must never be counted, regardless of array position.
      expect(totalSpan).toBe(45);
      expect(service.legs!.map((l) => l.legIndex)).toEqual([0, 1]);
    });

    it('rejects when the service is a SESSION (mutual exclusivity with classResourceSlots)', () => {
      const sessionService = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('SESSION')
        .withResourceRequirements([])
        .withBufferAfterMinutes(null)
        .withClassResourceSlots([])
        .build();
      expect(() => sessionService.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM))).toThrow(
        BookingServiceBookingModelMismatchError,
      );
    });

    it('names the leg by its legIndex when legs are submitted out of order (TD72)', () => {
      const repeated = (legIndex: number) => ({
        ...leg(legIndex, ResourceType.EQUIPMENT),
        resourceRequirements: [
          { type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' as const },
          { type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' as const },
        ],
      });
      const legs = [repeated(1), leg(0, ResourceType.EQUIPMENT)];

      let thrown: unknown;
      try {
        service.setLegs(legs, twoActiveIds(ResourceType.EQUIPMENT));
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(ResourceRequirementSetInvalidError);
      expect((thrown as ResourceRequirementSetInvalidError).field).toBe(
        'legs.1.resourceRequirements.0.label',
      );
    });

    it('keeps leg ids across a second setLegs() with the same legIndexes (TD72)', () => {
      service.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));
      const ids = service.legs!.map((l) => l.id);

      service.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));

      expect(service.legs!.map((l) => l.id)).toEqual(ids);
    });

    it('rejects legs repeating the same legIndex', () => {
      expect(() =>
        service.setLegs(
          [leg(0), leg(0, ResourceType.STAFF)],
          activeIds(ResourceType.ROOM, ResourceType.STAFF),
        ),
      ).toThrow(ServiceLegInvalidError);
    });
  });

  describe('setBufferAfterMinutes()', () => {
    it('sets the buffer for a flat/non-legged service', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      service.setBufferAfterMinutes(15);
      expect(service.bufferAfterMinutes).toBe(15);
    });

    it('rejects when the service has legs (UC-053 A1, since legs use per-leg transition gaps)', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      service.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));
      expect(() => service.setBufferAfterMinutes(15)).toThrow(BookingServiceHasLegsError);
    });

    it('rejects when the service is a SESSION (mutual exclusivity)', () => {
      const sessionService = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('SESSION')
        .withResourceRequirements([])
        .withBufferAfterMinutes(null)
        .withClassResourceSlots([])
        .build();
      expect(() => sessionService.setBufferAfterMinutes(15)).toThrow(
        BookingServiceBookingModelMismatchError,
      );
    });

    it('rejects a negative buffer', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      expect(() => service.setBufferAfterMinutes(-1)).toThrow(
        ServiceBufferAfterMinutesInvalidError,
      );
    });

    it('allows a buffer of zero', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      service.setBufferAfterMinutes(0);
      expect(service.bufferAfterMinutes).toBe(0);
    });

    it('clears the override with null so the service inherits the tenant default again (TD51-S00)', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).withBufferAfterMinutes(15).build();
      service.setBufferAfterMinutes(null);
      expect(service.bufferAfterMinutes).toBeNull();
    });

    it('still rejects clearing the override on a legged service', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      service.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));
      expect(() => service.setBufferAfterMinutes(null)).toThrow(BookingServiceHasLegsError);
    });
  });

  describe('effectiveBufferAfterMinutes()', () => {
    it('inherits the tenant default when the override is null', () => {
      const service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBufferAfterMinutes(null)
        .build();
      expect(service.effectiveBufferAfterMinutes(45)).toBe(45);
    });

    it('uses an explicit override, never the tenant default', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).withBufferAfterMinutes(10).build();
      expect(service.effectiveBufferAfterMinutes(45)).toBe(10);
    });

    it('treats an explicit 0 as an override of zero, not as "unset"', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).withBufferAfterMinutes(0).build();
      expect(service.effectiveBufferAfterMinutes(45)).toBe(0);
    });
  });

  describe('setBookingPolicy()', () => {
    it('persists all policy fields', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      service.setBookingPolicy(
        policy({
          defaultApprovalMode: 'MANUAL_APPROVAL',
          manualHoldMinutes: 30,
          cancellationWindowHoursOverride: 24,
          recurrenceEligible: true,
          availabilityAlertEligible: true,
        }),
      );
      expect(service.bookingPolicy).toEqual(
        policy({
          defaultApprovalMode: 'MANUAL_APPROVAL',
          manualHoldMinutes: 30,
          cancellationWindowHoursOverride: 24,
          recurrenceEligible: true,
          availabilityAlertEligible: true,
        }),
      );
    });

    it('rejects durationPolicy=CUSTOMER_SELECTED with pricingPolicy=FIXED (UC-055 A2)', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      expect(() =>
        service.setBookingPolicy(
          policy({ durationPolicy: 'CUSTOMER_SELECTED', pricingPolicy: 'FIXED' }),
        ),
      ).toThrow(ServiceDurationPolicyRequiresPricingError);
    });

    it('rejects durationPolicy=CUSTOMER_SELECTED on a service that has legs (a legged service has a fixed length)', () => {
      const legged = new ServiceBuilder().withTenantId(TENANT).build();
      legged.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));

      expect(() =>
        legged.setBookingPolicy(
          policy({
            durationPolicy: 'CUSTOMER_SELECTED',
            pricingPolicy: 'PER_TIME_INCREMENT',
            durationMinMinutes: 30,
            durationMaxMinutes: 120,
            durationIncrementMinutes: 15,
            pricingIncrementMinutes: 15,
            pricePerIncrementAmount: 10,
          }),
        ),
      ).toThrow(BookingServiceLegsCustomDurationConflictError);
      expect(legged.bookingPolicy.durationPolicy).toBe('FIXED');
    });

    it('still accepts every other policy change on a service that has legs', () => {
      const legged = new ServiceBuilder().withTenantId(TENANT).build();
      legged.setLegs([leg(0), leg(1)], activeIds(ResourceType.ROOM));

      legged.setBookingPolicy(
        policy({ defaultApprovalMode: 'MANUAL_APPROVAL', manualHoldMinutes: 30 }),
      );

      expect(legged.bookingPolicy.defaultApprovalMode).toBe('MANUAL_APPROVAL');
    });

    it('accepts durationPolicy=CUSTOMER_SELECTED with a non-FIXED pricingPolicy', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      service.setBookingPolicy(
        policy({
          durationPolicy: 'CUSTOMER_SELECTED',
          pricingPolicy: 'PER_TIME_INCREMENT',
          durationMinMinutes: 30,
          durationMaxMinutes: 120,
          durationIncrementMinutes: 15,
          pricingIncrementMinutes: 15,
          pricePerIncrementAmount: 10,
        }),
      );
      expect(service.bookingPolicy.durationPolicy).toBe('CUSTOMER_SELECTED');
    });

    it('rejects on a SESSION service (UC-054/055 shared precondition)', () => {
      const sessionService = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('SESSION')
        .withResourceRequirements([])
        .withBufferAfterMinutes(null)
        .withClassResourceSlots([])
        .build();
      expect(() => sessionService.setBookingPolicy(policy())).toThrow(
        BookingServiceBookingConfigModelMismatchError,
      );
    });

    it('rejects durationMaxMinutes < durationMinMinutes even when resolved from a partial PATCH', () => {
      const error = policyErrorOf(
        policy({
          durationPolicy: 'CUSTOMER_SELECTED',
          pricingPolicy: 'PER_TIME_INCREMENT',
          durationMinMinutes: 120,
          durationMaxMinutes: 60,
          durationIncrementMinutes: 15,
          pricingIncrementMinutes: 15,
          pricePerIncrementAmount: 10,
        }),
      );
      expect(error).toBeInstanceOf(ServiceBookingPolicyInvalidError);
      expect(error).toMatchObject({
        code: BookingErrorCode.SERVICE_POLICY_DURATION_RANGE_INVALID,
        field: 'durationMaxMinutes',
      });
    });

    it('rejects pricingPolicy=PER_TIME_INCREMENT with no pricingIncrementMinutes/pricePerIncrementAmount', () => {
      const error = policyErrorOf(
        policy({
          durationPolicy: 'CUSTOMER_SELECTED',
          pricingPolicy: 'PER_TIME_INCREMENT',
          durationMinMinutes: 30,
          durationMaxMinutes: 120,
          durationIncrementMinutes: 15,
        }),
      );
      expect(error).toBeInstanceOf(ServiceBookingPolicyInvalidError);
      expect(error).toMatchObject({
        code: BookingErrorCode.SERVICE_POLICY_PRICING_DETAILS_REQUIRED,
        field: 'pricingIncrementMinutes',
      });
    });

    it('rejects durationPolicy=CUSTOMER_SELECTED with no duration bounds/increment set', () => {
      const error = policyErrorOf(
        policy({
          durationPolicy: 'CUSTOMER_SELECTED',
          pricingPolicy: 'PER_TIME_INCREMENT',
          pricingIncrementMinutes: 15,
          pricePerIncrementAmount: 10,
        }),
      );
      expect(error).toBeInstanceOf(ServiceBookingPolicyInvalidError);
      expect(error).toMatchObject({
        code: BookingErrorCode.SERVICE_POLICY_DURATION_DETAILS_REQUIRED,
        field: 'durationMinMinutes',
      });
    });

    it('rejects pricingPolicy=PER_TIME_INCREMENT with durationPolicy=FIXED (reverse pairing)', () => {
      const error = policyErrorOf(
        policy({
          durationPolicy: 'FIXED',
          pricingPolicy: 'PER_TIME_INCREMENT',
          pricingIncrementMinutes: 15,
          pricePerIncrementAmount: 10,
        }),
      );
      expect(error).toBeInstanceOf(ServiceBookingPolicyInvalidError);
      expect(error).toMatchObject({
        code: BookingErrorCode.SERVICE_POLICY_INCREMENT_PRICING_REQUIRES_CUSTOM_DURATION,
        field: 'durationPolicy',
      });
    });

    it('clears stale duration detail fields when durationPolicy reverts to FIXED', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      service.setBookingPolicy(
        policy({
          durationPolicy: 'FIXED',
          pricingPolicy: 'FIXED',
          durationMinMinutes: 30,
          durationMaxMinutes: 120,
          durationIncrementMinutes: 15,
        }),
      );
      expect(service.bookingPolicy.durationMinMinutes).toBeNull();
      expect(service.bookingPolicy.durationMaxMinutes).toBeNull();
      expect(service.bookingPolicy.durationIncrementMinutes).toBeNull();
    });

    it('clears stale pricing detail fields when pricingPolicy reverts to FIXED', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      service.setBookingPolicy(
        policy({
          durationPolicy: 'FIXED',
          pricingPolicy: 'FIXED',
          pricingIncrementMinutes: 15,
          pricePerIncrementAmount: 10,
        }),
      );
      expect(service.bookingPolicy.pricingIncrementMinutes).toBeNull();
      expect(service.bookingPolicy.pricePerIncrementAmount).toBeNull();
    });

    it('clears a stale minimumChargeAmount when pricingPolicy reverts to FIXED', () => {
      const service = new ServiceBuilder().withTenantId(TENANT).build();
      service.setBookingPolicy(
        policy({
          durationPolicy: 'FIXED',
          pricingPolicy: 'FIXED',
          minimumChargeAmount: 20,
        }),
      );
      expect(service.bookingPolicy.minimumChargeAmount).toBeNull();
    });
  });

  describe('changeBookingModel()', () => {
    it('changes bookingModel when the service has no booking history', () => {
      const service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('APPOINTMENT')
        .build();
      service.changeBookingModel(
        'SESSION',
        false,
        [
          ClassResourceSlot.create({
            type: ResourceType.ROOM,
            eligibleResourceIds: ['resource-1'],
          }),
        ],
        activeIds(ResourceType.ROOM),
      );
      expect(service.bookingModel).toBe('SESSION');
    });

    it('rejects converting to SESSION without classResourceSlots', () => {
      const service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('APPOINTMENT')
        .build();
      expect(() => service.changeBookingModel('SESSION', false)).toThrow(
        ClassResourceSlotBookingModelMismatchError,
      );
    });

    it('rejects a bookingModel change once the service has booking history (UC-056 A1)', () => {
      const service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('APPOINTMENT')
        .build();
      expect(() => service.changeBookingModel('SESSION', true)).toThrow(
        BookingServiceBookingModelImmutableError,
      );
    });

    it('allows an unchanged resubmission of the current value even with booking history (compare-before-validate)', () => {
      const service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('APPOINTMENT')
        .build();
      expect(() => service.changeBookingModel('APPOINTMENT', true)).not.toThrow();
      expect(service.bookingModel).toBe('APPOINTMENT');
    });

    it('clears resourceRequirements/legs/bufferAfterMinutes when switching to SESSION (mutual exclusivity)', () => {
      const service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('APPOINTMENT')
        .withResourceRequirements([ResourceRequirement.create(requirement(ResourceType.STAFF))])
        .withBufferAfterMinutes(30)
        .build();
      const slots = [
        ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['resource-1'] }),
      ];
      service.changeBookingModel('SESSION', false, slots, activeIds(ResourceType.ROOM));
      expect(service.resourceRequirements).toEqual([]);
      expect(service.legs).toBeNull();
      expect(service.bufferAfterMinutes).toBeNull();
      expect(service.classResourceSlots).toEqual(slots);
    });

    it('clears classResourceSlots when switching to APPOINTMENT (mutual exclusivity)', () => {
      const service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('SESSION')
        .withResourceRequirements([])
        .withBufferAfterMinutes(null)
        .withClassResourceSlots([])
        .build();
      service.changeBookingModel('APPOINTMENT', false);
      expect(service.classResourceSlots).toBeNull();
    });

    it('resets bookingPolicy to defaults when switching to SESSION (bookingPolicy is APPOINTMENT-only)', () => {
      const service = new ServiceBuilder()
        .withTenantId(TENANT)
        .withBookingModel('APPOINTMENT')
        .build();
      service.setBookingPolicy(
        policy({ defaultApprovalMode: 'MANUAL_APPROVAL', recurrenceEligible: true }),
      );
      expect(service.bookingPolicy.defaultApprovalMode).toBe('MANUAL_APPROVAL');

      const slots = [
        ClassResourceSlot.create({ type: ResourceType.ROOM, eligibleResourceIds: ['resource-1'] }),
      ];
      service.changeBookingModel('SESSION', false, slots, activeIds(ResourceType.ROOM));

      expect(service.bookingPolicy).toEqual(defaultServiceBookingPolicyProps());
    });
  });
});
