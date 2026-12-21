import MockAdapter from 'axios-mock-adapter';
import { afterEach, describe, expect, it } from 'vitest';
import type { AvailabilityResponse, AvailabilitySummaryResponse } from '@ikaro/types';
import { bffClient } from '@/shared/lib/api/bff-client';
import { fetchAvailability, fetchAvailabilitySummary } from './schedule';

// A single MockAdapter shared across both describe blocks below — constructing a second
// MockAdapter on the same axios instance replaces the first one's adapter, silently breaking it.
const mock = new MockAdapter(bffClient);

afterEach(() => mock.reset());

describe('fetchAvailabilitySummary', () => {
  it('returns the day summaries on a successful BFF response', async () => {
    const summary: AvailabilitySummaryResponse = [
      { date: '2026-06-15', available: true, slotCount: 5 },
      { date: '2026-06-16', available: false, slotCount: 0 },
    ];
    mock
      .onGet(
        '/schedule/availability/summary?from=2026-06-15&to=2026-06-28&serviceIds=svc-1%2Csvc-2',
      )
      .reply(200, summary);

    const result = await fetchAvailabilitySummary('lavacar-beloauto', '2026-06-15', '2026-06-28', [
      'svc-1',
      'svc-2',
    ]);

    expect(result).toEqual(summary);
    expect(mock.history.get?.[0]?.headers?.['X-Tenant-Slug']).toBe('lavacar-beloauto');
  });

  it('rejects when the BFF returns an error', async () => {
    mock
      .onGet('/schedule/availability/summary?from=2026-06-15&to=2026-06-28&serviceIds=svc-1')
      .reply(500);

    await expect(
      fetchAvailabilitySummary('lavacar-beloauto', '2026-06-15', '2026-06-28', ['svc-1']),
    ).rejects.toThrow();
  });
});

describe('fetchAvailability', () => {
  it('returns the availability for a date on a successful BFF response', async () => {
    const availability: AvailabilityResponse = {
      date: '2026-06-15',
      slots: [
        {
          startsAt: '2026-06-15T09:00:00.000Z',
          appointmentEndsAt: '2026-06-15T10:00:00.000Z',
          endsAt: '2026-06-15T10:00:00.000Z',
        },
      ],
      available: true,
    };
    mock.onGet('/schedule/availability?date=2026-06-15&serviceIds=svc-1').reply(200, availability);

    const result = await fetchAvailability('lavacar-beloauto', '2026-06-15', ['svc-1']);

    expect(result).toEqual(availability);
    expect(mock.history.get?.[0]?.headers?.['X-Tenant-Slug']).toBe('lavacar-beloauto');
  });

  it('rejects when the BFF returns an error', async () => {
    mock.onGet('/schedule/availability?date=2026-06-15&serviceIds=svc-1').reply(500);

    await expect(fetchAvailability('lavacar-beloauto', '2026-06-15', ['svc-1'])).rejects.toThrow();
  });
});

describe('availability flow params (resourceSelections / durationMinutes)', () => {
  const SERVICE = '10000000-0000-4000-8000-000000000001';
  const KIT = '20000000-0000-4000-8000-000000000001';
  const CAMERA = '20000000-0000-4000-8000-000000000002';
  const E1 = '30000000-0000-4000-8000-000000000001';
  const E2 = '30000000-0000-4000-8000-000000000002';
  const picks = [
    { serviceId: SERVICE, requirementId: KIT, resourceId: E1 },
    { serviceId: SERVICE, requirementId: CAMERA, resourceId: E2 },
  ] as const;
  const encoded = `${SERVICE}:${KIT}:${E1},${SERVICE}:${CAMERA}:${E2}`;

  it('encodes the picks as one comma-joined param and sends the duration on the day query', async () => {
    mock.onGet().reply(200, { date: '2026-06-15', slots: [], available: false });

    await fetchAvailability('lavacar-beloauto', '2026-06-15', ['svc-1'], {
      resourceSelections: picks,
      durationMinutes: 90,
    });

    const params = new URLSearchParams(mock.history.get?.[0]?.url?.split('?')[1]);
    expect(params.get('resourceSelections')).toBe(encoded);
    expect(params.get('durationMinutes')).toBe('90');
  });

  it('names two same-type requirements apart, one <serviceId>:<requirementId>:<resourceId> each', async () => {
    mock.onGet().reply(200, { date: '2026-06-15', slots: [], available: false });

    await fetchAvailability('lavacar-beloauto', '2026-06-15', [SERVICE], {
      resourceSelections: picks,
    });

    // The backend reads this grammar with ResourceSelectionsQuerySchema (packages/validation).
    // apps/web never imports that package, so the exact string is pinned here and the same literal
    // is parsed in packages/validation/src/booking.spec.ts ("the exact two-pick string").
    const params = new URLSearchParams(mock.history.get?.[0]?.url?.split('?')[1]);
    expect(params.get('resourceSelections')?.split(',')).toEqual([
      `${SERVICE}:${KIT}:${E1}`,
      `${SERVICE}:${CAMERA}:${E2}`,
    ]);
  });

  it('keeps the legacy four-part form for a reschedule of a booking that has no requirement id', async () => {
    mock.onGet().reply(200, { date: '2026-06-15', slots: [], available: false });

    await fetchAvailability('lavacar-beloauto', '2026-06-15', ['svc-1'], {
      resourceSelections: [
        {
          serviceId: 'svc-1',
          legIndex: null,
          resourceType: 'STAFF',
          resourceId: 'r-1',
          requirementId: null,
        },
        {
          serviceId: 'svc-1',
          legIndex: 2,
          resourceType: 'ROOM',
          resourceId: 'r-2',
          requirementId: KIT,
        },
      ],
    });

    const params = new URLSearchParams(mock.history.get?.[0]?.url?.split('?')[1]);
    expect(params.get('resourceSelections')).toBe('svc-1:-:STAFF:r-1,svc-1:2:ROOM:r-2');
  });

  it('sends the same params on the summary query', async () => {
    mock.onGet().reply(200, []);

    await fetchAvailabilitySummary('lavacar-beloauto', '2026-06-15', '2026-06-28', ['svc-1'], {
      resourceSelections: picks,
    });

    const params = new URLSearchParams(mock.history.get?.[0]?.url?.split('?')[1]);
    expect(params.get('resourceSelections')).toBe(encoded);
    expect(params.has('durationMinutes')).toBe(false);
  });

  it('leaves the query byte-identical when no flow param is given or the picks are empty', async () => {
    mock.onGet().reply(200, { date: '2026-06-15', slots: [], available: false });

    await fetchAvailability('lavacar-beloauto', '2026-06-15', ['svc-1'], {
      resourceSelections: [],
    });

    expect(mock.history.get?.[0]?.url).toBe(
      '/schedule/availability?date=2026-06-15&serviceIds=svc-1',
    );
  });
});
