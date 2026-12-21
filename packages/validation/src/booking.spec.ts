import {
  DurationMinutesQuerySchema,
  isResourceIdExclusiveOfSelections,
  QuoteServiceDurationQuerySchema,
  ListRecurringBookingSchedulesQuerySchema,
  RequestRecurringBookingScheduleBodySchema,
  ResourceRequirementSchema,
  ResourceSelectionSchema,
  ResourceSelectionsQuerySchema,
  ResourceSelectionsQueryStringSchema,
  ScheduleClosuresRangeQuerySchema,
  ScheduleDayGridQuerySchema,
  ServiceLegSchema,
  UpdateServiceBookingPolicySchema,
  UpdateServiceResourceRequirementsSchema,
  UpdateServicePublicPageSchema,
  MarkBookingNoShowSchema,
  CorrectBookingNoShowSchema,
} from './booking';

describe('UpdateServiceBookingPolicySchema — recurringHorizonDays', () => {
  it.each([1, 90, 180, null])('accepts %j', (recurringHorizonDays) => {
    expect(UpdateServiceBookingPolicySchema.safeParse({ recurringHorizonDays }).success).toBe(true);
  });

  it('accepts an omitted field', () => {
    expect(UpdateServiceBookingPolicySchema.safeParse({}).success).toBe(true);
  });

  it.each([0, -1, 181, 365, 1.5])('rejects %j', (recurringHorizonDays) => {
    expect(UpdateServiceBookingPolicySchema.safeParse({ recurringHorizonDays }).success).toBe(
      false,
    );
  });
});

describe('flat resource requirements vs leg requirements (TD51-S00)', () => {
  it('accepts an empty flat requirements list — the supported resource-free service', () => {
    expect(
      UpdateServiceResourceRequirementsSchema.safeParse({ resourceRequirements: [] }).success,
    ).toBe(true);
  });

  it('still rejects more than 20 flat requirements', () => {
    const requirement = { type: 'ROOM', selectionMode: 'AUTO_ANY' };
    expect(
      UpdateServiceResourceRequirementsSchema.safeParse({
        resourceRequirements: Array.from({ length: 21 }, () => requirement),
      }).success,
    ).toBe(false);
  });

  it('keeps rejecting a leg with no resource requirement', () => {
    expect(
      ServiceLegSchema.safeParse({
        legIndex: 0,
        name: 'Sauna',
        durationMinutes: 20,
        resourceRequirements: [],
      }).success,
    ).toBe(false);
  });
});

describe('ScheduleDayGridQuerySchema', () => {
  it('accepts a real calendar date', () => {
    expect(ScheduleDayGridQuerySchema.safeParse({ date: '2026-06-01' }).success).toBe(true);
  });

  it('rejects a calendar-impossible date as a date-format issue on the date field', () => {
    const result = ScheduleDayGridQuerySchema.safeParse({ date: '2026-02-30' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      code: 'invalid_format',
      format: 'date',
      path: ['date'],
    });
  });
});

describe('ScheduleClosuresRangeQuerySchema', () => {
  const RESOURCE_ID = '0197a1f0-0000-7000-8000-000000000001';

  it('accepts a from/to range with an optional resourceId', () => {
    expect(
      ScheduleClosuresRangeQuerySchema.safeParse({ from: '2026-06-01', to: '2026-06-30' }).success,
    ).toBe(true);
    expect(
      ScheduleClosuresRangeQuerySchema.safeParse({
        from: '2026-06-01',
        to: '2026-06-30',
        resourceId: RESOURCE_ID,
      }).success,
    ).toBe(true);
  });

  it('rejects a calendar-impossible bound', () => {
    const result = ScheduleClosuresRangeQuerySchema.safeParse({
      from: '2026-06-01',
      to: '2026-06-31',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ format: 'date', path: ['to'] });
  });

  it('rejects a non-uuid resourceId', () => {
    expect(
      ScheduleClosuresRangeQuerySchema.safeParse({
        from: '2026-06-01',
        to: '2026-06-30',
        resourceId: 'not-a-uuid',
      }).success,
    ).toBe(false);
  });
});

describe('ListRecurringBookingSchedulesQuerySchema', () => {
  it('defaults to limit 25, offset 0 and no status filter', () => {
    expect(ListRecurringBookingSchedulesQuerySchema.parse({})).toEqual({ limit: 25, offset: 0 });
  });

  it('coerces query-string numbers and accepts a status', () => {
    expect(
      ListRecurringBookingSchedulesQuerySchema.parse({
        limit: '10',
        offset: '20',
        status: 'PENDING_APPROVAL',
      }),
    ).toEqual({ limit: 10, offset: 20, status: 'PENDING_APPROVAL' });
  });

  it.each([{ limit: '0' }, { limit: '101' }, { offset: '-1' }, { status: 'NOPE' }])(
    'rejects out-of-range input %j',
    (input) => {
      expect(ListRecurringBookingSchedulesQuerySchema.safeParse(input).success).toBe(false);
    },
  );
});

describe('MarkBookingNoShowSchema', () => {
  it('accepts a missing body and defaults it to an empty object', () => {
    expect(MarkBookingNoShowSchema.parse(undefined)).toEqual({});
  });

  it('trims the reason and caps it at 500 characters', () => {
    expect(MarkBookingNoShowSchema.parse({ reason: '  ok  ' })).toEqual({ reason: 'ok' });
    expect(MarkBookingNoShowSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
    expect(MarkBookingNoShowSchema.safeParse({ reason: '   ' }).success).toBe(false);
  });
});

describe('CorrectBookingNoShowSchema', () => {
  const ok = { correctedStatus: 'COMPLETED', reason: 'Cliente foi atendido.' };

  it('accepts COMPLETED with a 10–500 character trimmed reason', () => {
    expect(CorrectBookingNoShowSchema.safeParse(ok).success).toBe(true);
  });

  it.each([
    { ...ok, correctedStatus: 'CANCELLED' },
    { ...ok, reason: '   curto   ' },
    { ...ok, reason: 'x'.repeat(501) },
    { correctedStatus: 'COMPLETED' },
  ])('rejects %j', (input) => {
    expect(CorrectBookingNoShowSchema.safeParse(input).success).toBe(false);
  });
});

describe('ResourceSelectionsQuerySchema', () => {
  const serviceId = '0198a000-0000-7000-8000-000000000001';
  const staffId = '0198a000-0000-7000-8000-000000000002';
  const roomId = '0198a000-0000-7000-8000-000000000003';

  it('parses comma-joined items, mapping "-" to a null legIndex', () => {
    const result = ResourceSelectionsQuerySchema.safeParse(
      `${serviceId}:-:STAFF:${staffId},${serviceId}:2:ROOM:${roomId}`,
    );
    expect(result.success).toBe(true);
    expect(result.data).toEqual([
      { serviceId, legIndex: null, resourceType: 'STAFF', resourceId: staffId },
      { serviceId, legIndex: 2, resourceType: 'ROOM', resourceId: roomId },
    ]);
  });

  it('parses the requirement-keyed grammar <serviceId>:<requirementId>:<resourceId> (TD72)', () => {
    const requirementId = '0198a000-0000-7000-8000-000000000009';
    const result = ResourceSelectionsQuerySchema.safeParse(
      `${serviceId}:${requirementId}:${staffId},${serviceId}:${requirementId}:${roomId}`,
    );
    expect(result.success).toBe(true);
    expect(result.data).toEqual([
      { requirementId, resourceId: staffId },
      { requirementId, resourceId: roomId },
    ]);
  });

  it('parses the exact two-pick string the web availability fetcher emits (same literal as apps/web schedule.spec.ts)', () => {
    const kit = '20000000-0000-4000-8000-000000000001';
    const camera = '20000000-0000-4000-8000-000000000002';
    const kitA = '30000000-0000-4000-8000-000000000001';
    const cameraB = '30000000-0000-4000-8000-000000000002';
    const result = ResourceSelectionsQuerySchema.safeParse(
      '10000000-0000-4000-8000-000000000001:20000000-0000-4000-8000-000000000001:30000000-0000-4000-8000-000000000001,' +
        '10000000-0000-4000-8000-000000000001:20000000-0000-4000-8000-000000000002:30000000-0000-4000-8000-000000000002',
    );
    expect(result.success).toBe(true);
    expect(result.data).toEqual([
      { requirementId: kit, resourceId: kitA },
      { requirementId: camera, resourceId: cameraB },
    ]);
  });

  it('rejects one list that mixes the requirement-keyed and the legacy grammar', () => {
    const requirementId = '0198a000-0000-7000-8000-000000000009';
    expect(
      ResourceSelectionsQuerySchema.safeParse(
        `${serviceId}:${requirementId}:${staffId},${serviceId}:-:STAFF:${staffId}`,
      ).success,
    ).toBe(false);
  });

  it.each([
    ['a non-uuid requirementId', `${serviceId}:nope:${staffId}`],
    ['a non-uuid serviceId', `nope:0198a000-0000-7000-8000-000000000009:${staffId}`],
    [
      'a non-uuid resourceId in the new grammar',
      `${serviceId}:0198a000-0000-7000-8000-000000000009:x`,
    ],
  ])('rejects %s', (_label, raw) => {
    expect(ResourceSelectionsQuerySchema.safeParse(raw).success).toBe(false);
  });

  it.each([
    ['too few segments', `${serviceId}:-:STAFF`],
    ['too many segments', `${serviceId}:-:STAFF:${staffId}:x`],
    ['an empty item', `${serviceId}:-:STAFF:${staffId},`],
    ['a non-numeric legIndex', `${serviceId}:x:STAFF:${staffId}`],
    ['a negative legIndex', `${serviceId}:-1:STAFF:${staffId}`],
    ['an unknown resourceType', `${serviceId}:-:WIZARD:${staffId}`],
    ['a non-uuid resourceId', `${serviceId}:-:STAFF:not-a-uuid`],
  ])('rejects %s', (_label, raw) => {
    expect(ResourceSelectionsQuerySchema.safeParse(raw).success).toBe(false);
  });

  it('rejects more than 100 items', () => {
    const item = `${serviceId}:-:STAFF:${staffId}`;
    expect(ResourceSelectionsQuerySchema.safeParse(Array(101).fill(item).join(',')).success).toBe(
      false,
    );
  });
});

describe('ResourceSelectionSchema', () => {
  const ids = {
    requirementId: '0198a000-0000-7000-8000-000000000009',
    serviceId: '0198a000-0000-7000-8000-000000000001',
    resourceId: '0198a000-0000-7000-8000-000000000002',
  };

  it('accepts a pick by requirement id', () => {
    const pick = { requirementId: ids.requirementId, resourceId: ids.resourceId };
    expect(ResourceSelectionSchema.parse(pick)).toEqual(pick);
  });

  it('still accepts the legacy pick by service, leg and type until TD72 Story 7', () => {
    const pick = {
      serviceId: ids.serviceId,
      legIndex: null,
      resourceType: 'STAFF',
      resourceId: ids.resourceId,
    };
    expect(ResourceSelectionSchema.parse(pick)).toEqual(pick);
  });

  it.each([
    ['a pick naming neither', { resourceId: ids.resourceId }],
    ['a non-uuid requirementId', { requirementId: 'x', resourceId: ids.resourceId }],
    ['a legacy pick without a type', { serviceId: ids.serviceId, resourceId: ids.resourceId }],
  ])('rejects %s', (_label, pick) => {
    expect(ResourceSelectionSchema.safeParse(pick).success).toBe(false);
  });
});

describe('isResourceIdExclusiveOfSelections', () => {
  it.each([
    [{}, true],
    [{ resourceId: 'r' }, true],
    [{ resourceSelections: [] }, true],
    [{ resourceId: 'r', resourceSelections: [] }, false],
  ])('%j → %s', (query, expected) => {
    expect(isResourceIdExclusiveOfSelections(query)).toBe(expected);
  });
});

describe('ResourceSelectionsQueryStringSchema', () => {
  const serviceId = '0198a000-0000-7000-8000-000000000001';
  const resourceId = '0198a000-0000-7000-8000-000000000002';

  it('keeps a valid value as the original string (no re-serialization needed by a proxy)', () => {
    const raw = `${serviceId}:-:STAFF:${resourceId},${serviceId}:1:ROOM:${resourceId}`;

    const result = ResourceSelectionsQueryStringSchema.safeParse(raw);

    expect(result.success).toBe(true);
    expect(result.data).toBe(raw);
  });

  it.each(['nope', `${serviceId}:-:WIZARD:${resourceId}`, `${serviceId}:-:STAFF:x`])(
    'rejects %s',
    (raw) => {
      expect(ResourceSelectionsQueryStringSchema.safeParse(raw).success).toBe(false);
    },
  );
});

describe('DurationMinutesQuerySchema / QuoteServiceDurationQuerySchema', () => {
  it('coerces a query-string duration to a positive integer', () => {
    expect(DurationMinutesQuerySchema.parse('90')).toBe(90);
  });

  it.each(['0', '-30', '1.5', 'abc', ''])('rejects %j', (raw) => {
    expect(DurationMinutesQuerySchema.safeParse(raw).success).toBe(false);
  });

  it('keeps durationMinutes optional on the quote query', () => {
    expect(QuoteServiceDurationQuerySchema.safeParse({}).success).toBe(true);
    expect(QuoteServiceDurationQuerySchema.parse({ durationMinutes: '60' })).toEqual({
      durationMinutes: 60,
    });
  });
});

describe('RequestRecurringBookingScheduleBodySchema renewsScheduleId (M23-S35)', () => {
  const body = {
    serviceId: '00000000-0000-4000-8000-000000000002',
    recurrence: {
      frequency: 'WEEKLY' as const,
      daysOfWeek: ['tuesday' as const],
      startTime: '10:00',
      durationMinutes: 60,
    },
    startsOn: '2026-11-03',
    endsOn: '2026-12-01',
  };

  it('accepts a body without renewsScheduleId', () => {
    expect(RequestRecurringBookingScheduleBodySchema.safeParse(body).success).toBe(true);
  });

  it('accepts and keeps a uuid renewsScheduleId', () => {
    const renewsScheduleId = '00000000-0000-4000-8000-000000000009';
    const result = RequestRecurringBookingScheduleBodySchema.safeParse({
      ...body,
      renewsScheduleId,
    });
    expect(result.success).toBe(true);
    expect(result.data?.renewsScheduleId).toBe(renewsScheduleId);
  });

  it('rejects a renewsScheduleId that is not a uuid', () => {
    const result = RequestRecurringBookingScheduleBodySchema.safeParse({
      ...body,
      renewsScheduleId: 'not-a-uuid',
    });
    expect(result.success).toBe(false);
  });
});

describe('UpdateServicePublicPageSchema (TD56-S03)', () => {
  it('accepts an empty body (every field is optional) and a publish-only body', () => {
    expect(UpdateServicePublicPageSchema.safeParse({}).success).toBe(true);
    expect(UpdateServicePublicPageSchema.safeParse({ published: false }).success).toBe(true);
  });

  it('distinguishes "profile omitted" (unchanged) from "profile null" (clear it)', () => {
    expect(UpdateServicePublicPageSchema.parse({ published: true }).profile).toBeUndefined();
    expect(UpdateServicePublicPageSchema.parse({ profile: null }).profile).toBeNull();
  });

  it('accepts a full profile at the exact limits', () => {
    const result = UpdateServicePublicPageSchema.safeParse({
      profile: {
        coverImageUrl: 'tmp/t/service-profile/u/cover.webp',
        galleryImageUrls: Array.from({ length: 8 }, (_, i) => `g${i}.webp`),
        longDescription: 'x'.repeat(4000),
        inclusions: Array.from({ length: 12 }, () => 'x'.repeat(120)),
        preparationNotes: 'x'.repeat(1000),
      },
    });
    expect(result.success).toBe(true);
  });

  it.each([
    [
      'a 9th gallery image',
      { galleryImageUrls: Array.from({ length: 9 }, (_, i) => `g${i}.webp`) },
    ],
    ['a 4001-char description', { longDescription: 'x'.repeat(4001) }],
    ['a 13th inclusion', { inclusions: Array.from({ length: 13 }, () => 'x') }],
    ['a 121-char inclusion', { inclusions: ['x'.repeat(121)] }],
    ['1001-char notes', { preparationNotes: 'x'.repeat(1001) }],
    ['an empty image path', { coverImageUrl: '' }],
  ])('rejects %s', (_label, profile) => {
    expect(UpdateServicePublicPageSchema.safeParse({ profile }).success).toBe(false);
  });

  it('does not accept a slug from the client (the system generates it)', () => {
    const parsed = UpdateServicePublicPageSchema.parse({ published: true, publicSlug: 'mine' });
    expect(parsed).not.toHaveProperty('publicSlug');
  });
});

describe('requirement id and label (TD72)', () => {
  const requirement = { type: 'EQUIPMENT', selectionMode: 'AUTO_ANY' };

  it('accepts an omitted id and label, a uuid id, a trimmed label and a null label', () => {
    const parse = (extra: object) =>
      ResourceRequirementSchema.safeParse({ ...requirement, ...extra });
    expect(parse({}).success).toBe(true);
    expect(parse({ id: '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b' }).success).toBe(true);
    expect(parse({ label: null }).success).toBe(true);
    const trimmed = parse({ label: '  Lighting kit  ' });
    expect(trimmed.success && trimmed.data.label).toBe('Lighting kit');
  });

  it('rejects a non-uuid id, a blank label and a label over 80 characters', () => {
    const parse = (extra: object) =>
      ResourceRequirementSchema.safeParse({ ...requirement, ...extra });
    expect(parse({ id: 'not-a-uuid' }).success).toBe(false);
    expect(parse({ label: '   ' }).success).toBe(false);
    expect(parse({ label: 'x'.repeat(81) }).success).toBe(false);
    expect(parse({ label: 'x'.repeat(80) }).success).toBe(true);
  });

  it('accepts an optional leg id', () => {
    const leg = {
      legIndex: 0,
      name: 'Sauna',
      durationMinutes: 20,
      resourceRequirements: [requirement],
    };
    expect(ServiceLegSchema.safeParse(leg).success).toBe(true);
    expect(
      ServiceLegSchema.safeParse({ ...leg, id: '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b' }).success,
    ).toBe(true);
    expect(ServiceLegSchema.safeParse({ ...leg, id: 'nope' }).success).toBe(false);
  });
});
