import type { Page } from '@playwright/test';
import type { ResourceSelectionQueryItem } from '@ikaro/types';
import {
  createService,
  makeUniqueServiceName,
  setBookingPolicy,
  setResourceRequirements,
  legRequirementIdOf,
  requirementIdOf,
  setServiceLegs,
} from '../services';
import { seedResource } from './flow';

// Seeds for the bundle / journey / variable-duration booking specs (M23-S11b). Every resource is
// freshly created and every requirement restricted to it, so other specs' resources never leak
// into the picker or the availability.

export interface SeededResource {
  readonly id: string;
  readonly name: string;
}

export interface SeededService {
  readonly serviceId: string;
  readonly name: string;
}

async function newService(
  page: Page,
  prefix: string,
  durationMinutes: number,
  priceAmount: number,
): Promise<SeededService> {
  const service = await createService(page, {
    name: makeUniqueServiceName(prefix),
    priceAmount,
    durationMinutes,
    loyaltyPointsValue: 10,
  });
  return { serviceId: service.serviceId, name: service.name };
}

export interface SeededVariableDurationService {
  readonly service: SeededService;
  readonly room: SeededResource;
  readonly resourceIds: readonly string[];
}

// A per-time service (R$ 50,00 / hour, 1h to 3h in 1h steps) on its own room — the customer
// picks the duration and the server quotes the total.
export async function seedVariableDurationService(
  page: Page,
  prefix = 'e2e-por-tempo',
): Promise<SeededVariableDurationService> {
  const room = await seedResource(page, 'ROOM');
  const service = await newService(page, prefix, 60, 50);
  await setResourceRequirements(page, service.serviceId, [
    { type: 'ROOM', selectionMode: 'AUTO_FUNGIBLE_POOL', resourcePoolIds: [room.id] },
  ]);
  await setBookingPolicy(page, service.serviceId, {
    durationPolicy: 'CUSTOMER_SELECTED',
    durationMinMinutes: 60,
    durationMaxMinutes: 180,
    durationIncrementMinutes: 60,
    pricingPolicy: 'PER_TIME_INCREMENT',
    pricingIncrementMinutes: 60,
    pricePerIncrementAmount: 50,
    minimumChargeAmount: null,
  });
  return { service, room, resourceIds: [room.id] };
}

export interface SeededJourney {
  readonly service: SeededService;
  readonly autoRoom: SeededResource;
  readonly poolRoom: SeededResource;
  readonly staffs: readonly SeededResource[];
  readonly equipments: readonly SeededResource[];
  readonly resourceIds: readonly string[];
  // The ids the chosen-staff (leg 1) and chosen-equipment (leg 2) picks name (TD72).
  readonly staffRequirementId: string;
  readonly equipmentRequirementId: string;
}

// Sauna (20, automatic room) +10 · Massagem (30, chosen staff + a fungible-pool room) +5 ·
// Relaxamento (20, chosen equipment): 20+10 + 30+5 + 20 = 85 min. The service's own duration is
// its legs' span (the backend writes it when the legs are set).
export async function seedJourney(page: Page, prefix = 'e2e-jornada'): Promise<SeededJourney> {
  const autoRoom = await seedResource(page, 'ROOM');
  const poolRoom = await seedResource(page, 'ROOM');
  const staffs = [await seedResource(page, 'STAFF'), await seedResource(page, 'STAFF')];
  const equipments = [await seedResource(page, 'EQUIPMENT'), await seedResource(page, 'EQUIPMENT')];
  const service = await newService(page, prefix, 85, 260);
  const legs = await setServiceLegs(page, service.serviceId, [
    {
      legIndex: 0,
      name: 'Sauna',
      durationMinutes: 20,
      transitionGapAfterMinutes: 10,
      resourceRequirements: [
        { type: 'ROOM', selectionMode: 'AUTO_ANY', resourcePoolIds: [autoRoom.id] },
      ],
    },
    {
      legIndex: 1,
      name: 'Massagem',
      durationMinutes: 30,
      transitionGapAfterMinutes: 5,
      resourceRequirements: [
        {
          type: 'STAFF',
          selectionMode: 'CUSTOMER_CHOICE',
          resourcePoolIds: staffs.map((s) => s.id),
        },
        { type: 'ROOM', selectionMode: 'AUTO_FUNGIBLE_POOL', resourcePoolIds: [poolRoom.id] },
      ],
    },
    {
      legIndex: 2,
      name: 'Relaxamento',
      durationMinutes: 20,
      resourceRequirements: [
        {
          type: 'EQUIPMENT',
          selectionMode: 'CUSTOMER_CHOICE',
          resourcePoolIds: equipments.map((e) => e.id),
        },
      ],
    },
  ]);
  return {
    service,
    autoRoom,
    poolRoom,
    staffs,
    equipments,
    staffRequirementId: legRequirementIdOf(legs, 1, 'STAFF'),
    equipmentRequirementId: legRequirementIdOf(legs, 2, 'EQUIPMENT'),
    resourceIds: [
      autoRoom.id,
      poolRoom.id,
      ...staffs.map((s) => s.id),
      ...equipments.map((e) => e.id),
    ],
  };
}

// The chosen-staff (leg 1) and chosen-equipment (leg 2) picks of a seeded journey, first of each.
export function journeyPicks(journey: SeededJourney): ResourceSelectionQueryItem[] {
  const serviceId = journey.service.serviceId;
  return [
    { serviceId, requirementId: journey.staffRequirementId, resourceId: journey.staffs[0]!.id },
    {
      serviceId,
      requirementId: journey.equipmentRequirementId,
      resourceId: journey.equipments[0]!.id,
    },
  ];
}

export interface SeededBundle {
  readonly service: SeededService;
  readonly staffs: readonly SeededResource[];
  readonly room: SeededResource;
  readonly resourceIds: readonly string[];
  // The id of the chosen-staff requirement a pick names (TD72).
  readonly staffRequirementId: string;
}

// A bundle: a chosen staff member plus an automatic (fungible-pool) room — the customer is asked
// for the staff member only, and no room name ever reaches the customer.
export async function seedBundle(page: Page, prefix = 'e2e-pacote'): Promise<SeededBundle> {
  const staffs = [await seedResource(page, 'STAFF'), await seedResource(page, 'STAFF')];
  const room = await seedResource(page, 'ROOM');
  const service = await newService(page, prefix, 60, 180);
  const saved = await setResourceRequirements(page, service.serviceId, [
    { type: 'STAFF', selectionMode: 'CUSTOMER_CHOICE', resourcePoolIds: staffs.map((s) => s.id) },
    { type: 'ROOM', selectionMode: 'AUTO_FUNGIBLE_POOL', resourcePoolIds: [room.id] },
  ]);
  return {
    service,
    staffs,
    room,
    staffRequirementId: requirementIdOf(saved, 'STAFF'),
    resourceIds: [...staffs.map((s) => s.id), room.id],
  };
}

export const SAME_TYPE_LABELS = {
  first: 'Kit de iluminação',
  second: 'Câmera do estúdio',
} as const;

export interface SeededSameTypeService {
  readonly service: SeededService;
  /** Both requirements draw on these same two pieces of equipment, so picking both takes both. */
  readonly equipments: readonly SeededResource[];
  readonly resourceIds: readonly string[];
}

// One service with two labelled EQUIPMENT requirements drawing on one pool of exactly two items
// (the backend asks for a unique label once a type repeats): a customer fills each section from
// the same two, and a resource held by one section is offered, named, in the other.
export async function seedSameTypeService(
  page: Page,
  prefix = 'e2e-mesmo-tipo',
): Promise<SeededSameTypeService> {
  const equipments = [await seedResource(page, 'EQUIPMENT'), await seedResource(page, 'EQUIPMENT')];
  const service = await newService(page, prefix, 60, 150);
  const pool = equipments.map((equipment) => equipment.id);
  await setResourceRequirements(page, service.serviceId, [
    {
      label: SAME_TYPE_LABELS.first,
      type: 'EQUIPMENT',
      selectionMode: 'CUSTOMER_CHOICE',
      resourcePoolIds: pool,
    },
    {
      label: SAME_TYPE_LABELS.second,
      type: 'EQUIPMENT',
      selectionMode: 'CUSTOMER_CHOICE',
      resourcePoolIds: pool,
    },
  ]);
  return { service, equipments, resourceIds: pool };
}

// A plain fixed service (30 min, R$ 80,00) with no resource requirements beyond the default.
export async function seedFixedService(
  page: Page,
  prefix = 'e2e-avaliacao',
): Promise<SeededService> {
  return newService(page, prefix, 30, 80);
}

// "HH:MM–HH:MM" (a slot button) or "HH:MM – HH:MM" (a review row) -> minutes since midnight.
export function parseRange(text: string): { readonly start: number; readonly end: number } {
  const match = /(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/.exec(text);
  if (!match) throw new Error(`no time range in "${text}"`);
  const [, startHour, startMinute, endHour, endMinute] = match.map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  return { start: startHour * 60 + startMinute, end: endHour * 60 + endMinute };
}

// One fresh ROOM and a service (60 minutes unless `durationMinutes` says otherwise) restricted to
// it, so a resource-scoped closure or a competing booking on that room affects this service alone.
export async function seedSingleRoomService(
  page: Page,
  prefix: string,
  durationMinutes = 60,
): Promise<{
  readonly service: Awaited<ReturnType<typeof createService>>;
  readonly room: SeededResource;
}> {
  const room = await seedResource(page, 'ROOM');
  const service = await createService(page, {
    name: makeUniqueServiceName(prefix),
    priceAmount: 150,
    durationMinutes,
    loyaltyPointsValue: 10,
  });
  await setResourceRequirements(page, service.serviceId, [
    { type: 'ROOM', selectionMode: 'AUTO_FUNGIBLE_POOL', resourcePoolIds: [room.id] },
  ]);
  return { service, room };
}
