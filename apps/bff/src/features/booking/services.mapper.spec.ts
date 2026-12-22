import {
  GetPublicServiceIntakeSchemaResult,
  GetServiceIntakeSchemaResult,
  ServiceDetail,
} from './services.types';
import {
  toPublicServiceListResponse,
  toPublicServiceQuoteResponse,
  toPublicServiceResourceOptionsResponse,
  toPublicServiceDetailResponse,
  toPublicServiceResponse,
  toPublicServiceIntakeSchemaResponse,
  toServiceIntakeSchemaResponse,
  toStaffServiceEditViewResponse,
  toStaffServiceListResponse,
  toStaffServiceResponse,
} from './services.mapper';

const bookingPolicy = {
  defaultApprovalMode: null,
  manualHoldMinutes: null,
  cancellationWindowHoursOverride: null,
  rescheduleWindowHoursOverride: null,
  minBookingAdvanceHoursOverride: null,
  maxBookingAdvanceDaysOverride: null,
  effectiveMinBookingAdvanceHours: 0,
  effectiveMaxBookingAdvanceDays: 90,
  recurrenceEligible: false,
  recurringHorizonDays: null,
  availabilityAlertEligible: false,
  durationPolicy: 'FIXED' as const,
  durationMinMinutes: null,
  durationMaxMinutes: null,
  durationIncrementMinutes: null,
  pricingPolicy: 'FIXED' as const,
  pricingIncrementMinutes: null,
  pricePerIncrementAmount: null,
  minimumChargeAmount: null,
};

const serviceDetail: ServiceDetail = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Lavagem Completa',
  description: 'Lavagem exterior e interior',
  price: { amount: 150, currency: 'BRL', formatted: 'R$ 150,00' },
  durationMinutes: 60,
  loyaltyPointsValue: 10,
  requiresPickupAddress: false,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  bookingModel: 'APPOINTMENT',
  resourceRequirements: [],
  bufferAfterMinutes: 60,
  tenantDefaultBufferMinutes: 60,
  legs: null,
  classResourceSlots: null,
  bookingPolicy,
  publicPagePublished: false,
  publicSlug: null,
  publicProfile: null,
};

describe('toStaffServiceResponse()', () => {
  it('maps backend service detail fields to StaffServiceResponse', () => {
    const result = toStaffServiceResponse(serviceDetail);

    expect(result).toEqual({
      serviceId: '10000000-0000-4000-8000-000000000001',
      name: 'Lavagem Completa',
      description: 'Lavagem exterior e interior',
      price: { amount: 150, currency: 'BRL' },
      durationMinutes: 60,
      loyaltyPointsValue: 10,
      requiresPickupAddress: false,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      bookingModel: 'APPOINTMENT',
      resourceRequirements: [],
      bufferAfterMinutes: 60,
      tenantDefaultBufferMinutes: 60,
      legs: null,
      classResourceSlots: null,
      bookingPolicy,
      publicPagePublished: false,
      publicSlug: null,
      publicProfile: null,
    });
  });

  it('maps the inherit state: a null override with the backend-resolved effective buffer (TD51-S00)', () => {
    const result = toStaffServiceResponse({
      ...serviceDetail,
      bufferAfterMinutes: null,
      tenantDefaultBufferMinutes: 45,
    });

    expect(result.bufferAfterMinutes).toBeNull();
    expect(result.tenantDefaultBufferMinutes).toBe(45);
  });

  it('preserves a null description', () => {
    const result = toStaffServiceResponse({ ...serviceDetail, description: null });
    expect(result.description).toBeNull();
  });

  it('preserves isActive: false for deactivated services', () => {
    const result = toStaffServiceResponse({ ...serviceDetail, isActive: false });
    expect(result.isActive).toBe(false);
  });

  it('maps flat resourceRequirements', () => {
    const result = toStaffServiceResponse({
      ...serviceDetail,
      resourceRequirements: [
        {
          id: 'req-1',
          label: 'Photographer',
          type: 'STAFF',
          selectionMode: 'CUSTOMER_CHOICE',
          resourcePoolIds: null,
          requiredQuantity: 1,
        },
      ],
    });
    expect(result.resourceRequirements).toEqual([
      {
        id: 'req-1',
        label: 'Photographer',
        type: 'STAFF',
        selectionMode: 'CUSTOMER_CHOICE',
        resourcePoolIds: null,
        requiredQuantity: 1,
      },
    ]);
  });

  it('maps legs with their nested resourceRequirements', () => {
    const result = toStaffServiceResponse({
      ...serviceDetail,
      resourceRequirements: [],
      bufferAfterMinutes: null,
      tenantDefaultBufferMinutes: null,
      legs: [
        {
          id: 'leg-1',
          legIndex: 0,
          name: 'Etapa 1',
          durationMinutes: 20,
          resourceRequirements: [
            {
              id: 'leg-req-1',
              label: null,
              type: 'ROOM',
              selectionMode: 'AUTO_ANY',
              resourcePoolIds: null,
              requiredQuantity: 1,
            },
          ],
          transitionGapAfterMinutes: 5,
        },
      ],
    });
    expect(result.legs).toEqual([
      {
        id: 'leg-1',
        legIndex: 0,
        name: 'Etapa 1',
        durationMinutes: 20,
        resourceRequirements: [
          {
            id: 'leg-req-1',
            label: null,
            type: 'ROOM',
            selectionMode: 'AUTO_ANY',
            resourcePoolIds: null,
            requiredQuantity: 1,
          },
        ],
        transitionGapAfterMinutes: 5,
      },
    ]);
  });

  it('maps classResourceSlots for a SESSION service', () => {
    const result = toStaffServiceResponse({
      ...serviceDetail,
      bookingModel: 'SESSION',
      resourceRequirements: [],
      bufferAfterMinutes: null,
      classResourceSlots: [{ type: 'ROOM', eligibleResourceIds: ['r-1', 'r-2'] }],
    });
    expect(result.classResourceSlots).toEqual([
      { type: 'ROOM', eligibleResourceIds: ['r-1', 'r-2'] },
    ]);
  });
});

describe('toStaffServiceListResponse()', () => {
  it('maps each item and sets total to the item count', () => {
    const result = toStaffServiceListResponse({
      items: [serviceDetail, { ...serviceDetail, id: 'service-2', name: 'Cera' }],
    });

    expect(result.total).toBe(2);
    expect(result.items.map((i) => i.name)).toEqual(['Lavagem Completa', 'Cera']);
  });

  it('returns an empty list with total 0', () => {
    const result = toStaffServiceListResponse({ items: [] });
    expect(result).toEqual({ items: [], total: 0 });
  });
});

describe('toServiceIntakeSchemaResponse()', () => {
  const version = (n: number) => ({
    id: `schema-${n}`,
    version: n,
    questions: [
      { fieldKey: 'allergy', label: 'Alergia?', type: 'BOOLEAN' as const, required: true },
    ],
    consentText: `v${n}`,
    consentVersion: n,
    requiresNamedAttendees: n === 2,
    participantCountRequired: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  });

  it('maps the active version and history field by field', () => {
    const result: GetServiceIntakeSchemaResult = { active: version(2), history: [version(1)] };

    expect(toServiceIntakeSchemaResponse(result)).toEqual({
      active: version(2),
      history: [version(1)],
    });
  });

  it('keeps active null and history empty for a service that never published', () => {
    expect(toServiceIntakeSchemaResponse({ active: null, history: [] })).toEqual({
      active: null,
      history: [],
    });
  });

  it('drops any extra field the backend adds, so the BFF contract cannot drift silently', () => {
    const withExtra = {
      active: { ...version(1), internalOnly: 'x' },
      history: [],
    } as unknown as GetServiceIntakeSchemaResult;

    expect(toServiceIntakeSchemaResponse(withExtra).active).not.toHaveProperty('internalOnly');
  });
});

describe('toPublicServiceIntakeSchemaResponse() (M23-S02, UC-068)', () => {
  const version = (n: number) => ({
    id: `schema-${n}`,
    version: n,
    questions: [
      { fieldKey: 'allergy', label: 'Alergia?', type: 'BOOLEAN' as const, required: true },
    ],
    consentText: `v${n}`,
    consentVersion: n,
    requiresNamedAttendees: false,
    participantCountRequired: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  });

  it('maps the active version only, with no history key at all', () => {
    const result: GetPublicServiceIntakeSchemaResult = { active: version(1) };

    expect(toPublicServiceIntakeSchemaResponse(result)).toEqual({ active: version(1) });
    expect(toPublicServiceIntakeSchemaResponse(result)).not.toHaveProperty('history');
  });

  it('keeps active null for a service that never published', () => {
    expect(toPublicServiceIntakeSchemaResponse({ active: null })).toEqual({ active: null });
  });
});

describe('toStaffServiceEditViewResponse()', () => {
  it('composes the mapped service and the mapped intake schema into one response', () => {
    const result = toStaffServiceEditViewResponse(serviceDetail, { active: null, history: [] });

    expect(result.service.serviceId).toBe(serviceDetail.id);
    expect(result.intakeSchema).toEqual({ active: null, history: [] });
  });
});

describe('toPublicServiceResponse() (M23-S29)', () => {
  const sensitivePolicy = {
    ...bookingPolicy,
    defaultApprovalMode: 'MANUAL_APPROVAL' as const,
    manualHoldMinutes: 30,
    cancellationWindowHoursOverride: 24,
    rescheduleWindowHoursOverride: 24,
    minBookingAdvanceHoursOverride: 2,
    maxBookingAdvanceDaysOverride: 30,
    effectiveMinBookingAdvanceHours: 2,
    effectiveMaxBookingAdvanceDays: 30,
    availabilityAlertEligible: true,
    recurrenceEligible: true,
    recurringHorizonDays: 90,
    durationPolicy: 'CUSTOMER_SELECTED' as const,
    durationMinMinutes: 60,
    durationMaxMinutes: 240,
    durationIncrementMinutes: 30,
    pricingPolicy: 'PER_TIME_INCREMENT' as const,
    pricingIncrementMinutes: 60,
    pricePerIncrementAmount: 50,
    minimumChargeAmount: 80,
  };
  const privateService: ServiceDetail = {
    ...serviceDetail,
    resourceRequirements: [
      {
        id: 'req-1',
        label: 'Fotógrafo',
        type: 'STAFF',
        selectionMode: 'CUSTOMER_CHOICE',
        resourcePoolIds: ['pool-1', 'pool-2'],
        requiredQuantity: 1,
      },
    ],
    legs: [
      {
        id: 'leg-1',
        legIndex: 0,
        name: 'Etapa',
        durationMinutes: 30,
        resourceRequirements: [
          {
            id: 'leg-req-1',
            label: null,
            type: 'ROOM',
            selectionMode: 'AUTO_ANY',
            resourcePoolIds: ['room-1'],
            requiredQuantity: 2,
          },
        ],
        transitionGapAfterMinutes: 5,
      },
    ],
    classResourceSlots: [{ type: 'ROOM', eligibleResourceIds: ['room-1'] }],
    bookingPolicy: sensitivePolicy,
  };

  it('maps every retained and added field', () => {
    const result = toPublicServiceResponse(privateService);

    expect(result).toEqual({
      id: privateService.id,
      name: 'Lavagem Completa',
      description: 'Lavagem exterior e interior',
      price: { amount: 150, currency: 'BRL', formatted: 'R$ 150,00' },
      durationMinutes: 60,
      loyaltyPointsValue: 10,
      requiresPickupAddress: false,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      bookingModel: 'APPOINTMENT',
      resourceRequirements: [
        {
          requirementId: 'req-1',
          label: 'Fotógrafo',
          type: 'STAFF',
          selectionMode: 'CUSTOMER_CHOICE',
          requiredQuantity: 1,
        },
      ],
      legs: [
        {
          legIndex: 0,
          name: 'Etapa',
          durationMinutes: 30,
          resourceRequirements: [
            {
              requirementId: 'leg-req-1',
              label: null,
              type: 'ROOM',
              selectionMode: 'AUTO_ANY',
              requiredQuantity: 2,
            },
          ],
          transitionGapAfterMinutes: 5,
        },
      ],
      bookingPolicy: {
        effectiveMinBookingAdvanceHours: 2,
        effectiveMaxBookingAdvanceDays: 30,
        durationPolicy: 'CUSTOMER_SELECTED',
        durationMinMinutes: 60,
        durationMaxMinutes: 240,
        durationIncrementMinutes: 30,
        pricingPolicy: 'PER_TIME_INCREMENT',
        pricingIncrementMinutes: 60,
        pricePerIncrementAmount: 50,
        minimumChargeAmount: 80,
        recurrenceEligible: true,
        recurringHorizonDays: 90,
        availabilityAlertEligible: true,
      },
      publicSlug: null,
    });
  });

  it('maps availabilityAlertEligible as-is so the booking flow can offer the alert button (M23-S31)', () => {
    expect(toPublicServiceResponse(privateService).bookingPolicy.availabilityAlertEligible).toBe(
      true,
    );
    expect(toPublicServiceResponse(serviceDetail).bookingPolicy.availabilityAlertEligible).toBe(
      false,
    );
  });

  it('never exposes pool ids, overrides, approval policy, hold, class slots or buffer', () => {
    const serialized = JSON.stringify(toPublicServiceResponse(privateService));

    for (const leaked of [
      'resourcePoolIds',
      'pool-1',
      'room-1',
      'Override',
      'defaultApprovalMode',
      'manualHoldMinutes',
      'classResourceSlots',
      'bufferAfterMinutes',
      'tenantDefaultBufferMinutes',
    ]) {
      expect(serialized).not.toContain(leaked);
    }
  });

  it('keeps legs null for a flat service', () => {
    expect(toPublicServiceResponse(serviceDetail).legs).toBeNull();
  });
});

describe('toPublicServiceListResponse() (M23-S29)', () => {
  it('maps each item and keeps the { items } list shape', () => {
    const result = toPublicServiceListResponse({ items: [serviceDetail, serviceDetail] });

    expect(result.items).toHaveLength(2);
    expect(result).not.toHaveProperty('total');
  });
});

describe('toPublicServiceResourceOptionsResponse() / toPublicServiceQuoteResponse() (M23-S29)', () => {
  it('keeps only id and name on each option', () => {
    const result = toPublicServiceResourceOptionsResponse({
      requirements: [
        {
          requirementId: 'req-1',
          label: 'Lighting kit',
          serviceId: 's-1',
          legIndex: null,
          resourceType: 'STAFF',
          selectionMode: 'CUSTOMER_CHOICE',
          requiredQuantity: 1,
          options: [{ resourceId: 'r-1', name: 'Ana', refId: 'staff-uuid' } as never],
        },
      ],
    });

    expect(result.requirements[0].options).toEqual([{ resourceId: 'r-1', name: 'Ana' }]);
  });

  it('carries the requirement id and label a pick names (TD72)', () => {
    const [requirement] = toPublicServiceResourceOptionsResponse({
      requirements: [
        {
          requirementId: 'req-1',
          label: null,
          serviceId: 's-1',
          legIndex: 1,
          resourceType: 'EQUIPMENT',
          selectionMode: 'CUSTOMER_CHOICE',
          requiredQuantity: 2,
          options: [],
        },
      ],
    }).requirements;

    expect(requirement).toMatchObject({ requirementId: 'req-1', label: null, legIndex: 1 });
  });

  it('maps the quote to { durationMinutes, price: { amount, currency } }', () => {
    expect(
      toPublicServiceQuoteResponse({
        durationMinutes: 90,
        price: { amount: 100, currency: 'BRL', extra: 1 } as never,
      }),
    ).toEqual({ durationMinutes: 90, price: { amount: 100, currency: 'BRL' } });
  });
});

describe('public page fields (TD56-S03)', () => {
  const profile = {
    // The backend resolves a stored path to a full URL (TD56-S07); the BFF never rewrites it.
    coverImageUrl:
      'https://img.example.test/public-bucket/tenants/t/hotsite/service-profile/u/cover.webp',
    galleryImageUrls: [
      'https://img.example.test/public-bucket/tenants/t/hotsite/service-profile/u/g1.webp',
    ],
    longDescription: 'Texto',
    inclusions: ['Chá'],
    preparationNotes: 'Chegue cedo.',
  };

  it('toStaffServiceResponse() returns the switch, the generated slug and the stored profile', () => {
    const result = toStaffServiceResponse({
      ...serviceDetail,
      publicPagePublished: true,
      publicSlug: 'lavagem-completa',
      publicProfile: profile,
    });

    expect(result).toMatchObject({
      publicPagePublished: true,
      publicSlug: 'lavagem-completa',
      publicProfile: profile,
    });
  });

  it('passes the backend-resolved image URLs through unchanged in the staff and public detail responses (TD56-S07)', () => {
    const staff = toStaffServiceResponse({ ...serviceDetail, publicProfile: profile });
    const publicDetail = toPublicServiceDetailResponse({
      id: serviceDetail.id,
      name: 'Lavagem Completa',
      description: null,
      price: { amount: 150, currency: 'BRL', formatted: 'R$ 150,00' },
      durationMinutes: 60,
      loyaltyPointsValue: 10,
      durationPolicy: 'FIXED',
      publicSlug: 'lavagem-completa',
      profile,
    });

    for (const result of [staff.publicProfile, publicDetail.profile]) {
      expect(result?.coverImageUrl).toBe(profile.coverImageUrl);
      expect(result?.galleryImageUrls).toEqual(profile.galleryImageUrls);
    }
  });

  it('toPublicServiceResponse() exposes the slug only while the page is published', () => {
    const published = {
      ...serviceDetail,
      publicSlug: 'lavagem-completa',
      publicPagePublished: true,
    };
    const unpublished = { ...published, publicPagePublished: false };

    expect(toPublicServiceResponse(published).publicSlug).toBe('lavagem-completa');
    expect(toPublicServiceResponse(unpublished).publicSlug).toBeNull();
  });

  it('toPublicServiceResponse() never leaks the profile or the publish flag to an anonymous caller', () => {
    const result = toPublicServiceResponse({
      ...serviceDetail,
      publicPagePublished: true,
      publicSlug: 'lavagem-completa',
      publicProfile: profile,
    });

    expect(Object.keys(result)).not.toContain('publicProfile');
    expect(Object.keys(result)).not.toContain('publicPagePublished');
  });

  it('toPublicServiceDetailResponse() maps profile-facing fields only, ignoring anything extra from the backend', () => {
    const backend = {
      id: serviceDetail.id,
      name: 'Lavagem Completa',
      description: 'Lavagem exterior e interior',
      price: { amount: 150, currency: 'BRL', formatted: 'R$ 150,00' },
      durationMinutes: 60,
      loyaltyPointsValue: 10,
      durationPolicy: 'FIXED' as const,
      publicSlug: 'lavagem-completa',
      profile,
      bookingPolicy: { secret: true },
      resourceRequirements: [{ resourcePoolIds: ['x'] }],
    };

    const result = toPublicServiceDetailResponse(backend);

    expect(result).toEqual({
      id: serviceDetail.id,
      name: 'Lavagem Completa',
      description: 'Lavagem exterior e interior',
      price: { amount: 150, currency: 'BRL', formatted: 'R$ 150,00' },
      durationMinutes: 60,
      loyaltyPointsValue: 10,
      durationPolicy: 'FIXED',
      publicSlug: 'lavagem-completa',
      profile,
    });
  });
});
