import { describe, expect, it } from 'vitest';
import type {
  RecurringBookingScheduleListItem,
  RecurringScheduleResourceAssignment,
} from '@ikaro/types';
import {
  buildResourceRows,
  isApprovalHoldExpired,
  maxOccurrenceCount,
  sortByDecisionDeadline,
} from './recurring-approval';
import type { EditableRequirement } from '@/features/booking/model/editable-service-items';

function requirement(
  type: EditableRequirement['type'],
  selectionMode: EditableRequirement['selectionMode'],
  identity: { id?: string; label?: string | null } = {},
): EditableRequirement {
  return { type, selectionMode, resourcePoolIds: null, requiredQuantity: 1, ...identity };
}

function pick(
  resourceType: RecurringScheduleResourceAssignment['resourceType'],
  resourceId: string,
  requirementId: string | null = null,
  requirementLabel: string | null = null,
): RecurringScheduleResourceAssignment {
  return { resourceType, resourceId, requirementId, requirementLabel };
}

function schedule(
  overrides: Partial<RecurringBookingScheduleListItem> = {},
): RecurringBookingScheduleListItem {
  return {
    id: 's-1',
    customerId: 'c-1',
    serviceId: 'svc-1',
    serviceName: 'Sala Aurora',
    recurrence: {
      frequency: 'WEEKLY',
      daysOfWeek: ['tuesday'],
      startTime: '10:00',
      durationMinutes: 120,
    },
    startsOn: '2026-08-19',
    endsOn: '2026-11-11',
    status: 'PENDING_APPROVAL',
    assignmentPolicy: 'FIXED_ASSIGNMENT',
    approvalHoldExpiresAt: '2026-08-11T12:30:00.000Z',
    ...overrides,
  };
}

describe('maxOccurrenceCount', () => {
  it('counts the Tuesdays between two dates (the prototype\'s "até 13")', () => {
    // 19 Aug 2026 is a Wednesday, so the first Tuesday is 25 Aug and the last is 10 Nov.
    expect(maxOccurrenceCount(schedule())).toBe(12);
  });

  it('counts both ends inclusively', () => {
    // 2026-08-18 is a Tuesday.
    expect(maxOccurrenceCount(schedule({ startsOn: '2026-08-18', endsOn: '2026-08-18' }))).toBe(1);
  });

  it('counts every listed weekday', () => {
    const twice = schedule({
      startsOn: '2026-08-17',
      endsOn: '2026-08-23',
      recurrence: {
        frequency: 'WEEKLY',
        daysOfWeek: ['monday', 'thursday'],
        startTime: '09:00',
        durationMinutes: 60,
      },
    });

    expect(maxOccurrenceCount(twice)).toBe(2);
  });

  it('is zero when no listed weekday falls inside the term', () => {
    expect(maxOccurrenceCount(schedule({ startsOn: '2026-08-19', endsOn: '2026-08-20' }))).toBe(0);
  });
});

describe('isApprovalHoldExpired', () => {
  const now = new Date('2026-10-15T12:00:00.000Z').getTime();

  it('is true for a pending request whose hold has passed, even by a second', () => {
    expect(
      isApprovalHoldExpired(schedule({ approvalHoldExpiresAt: '2026-10-15T11:59:59.000Z' }), now),
    ).toBe(true);
  });

  it('is true exactly at the deadline (the backend refuses approval at "<= now")', () => {
    expect(
      isApprovalHoldExpired(schedule({ approvalHoldExpiresAt: '2026-10-15T12:00:00.000Z' }), now),
    ).toBe(true);
  });

  it('is false while the hold is still running', () => {
    expect(
      isApprovalHoldExpired(schedule({ approvalHoldExpiresAt: '2026-10-15T12:00:01.000Z' }), now),
    ).toBe(false);
  });

  it('is false for a request with no deadline or one that is not pending', () => {
    expect(isApprovalHoldExpired(schedule({ approvalHoldExpiresAt: null }), now)).toBe(false);
    expect(
      isApprovalHoldExpired(
        schedule({ status: 'ACTIVE', approvalHoldExpiresAt: '2026-10-15T11:00:00.000Z' }),
        now,
      ),
    ).toBe(false);
  });
});

describe('sortByDecisionDeadline', () => {
  it('puts the closest deadline first without mutating the input', () => {
    const later = schedule({ id: 'later', approvalHoldExpiresAt: '2026-08-11T13:00:00.000Z' });
    const sooner = schedule({ id: 'sooner', approvalHoldExpiresAt: '2026-08-11T12:00:00.000Z' });
    const input = [later, sooner];

    expect(sortByDecisionDeadline(input).map((s) => s.id)).toEqual(['sooner', 'later']);
    expect(input.map((s) => s.id)).toEqual(['later', 'sooner']);
  });

  it('sorts a request with no deadline last', () => {
    const none = schedule({ id: 'none', approvalHoldExpiresAt: null });
    const some = schedule({ id: 'some' });

    expect(sortByDecisionDeadline([none, some]).map((s) => s.id)).toEqual(['some', 'none']);
  });
});

describe('buildResourceRows', () => {
  it('draws no row for a service whose only requirement is NONE', () => {
    expect(buildResourceRows([requirement('LOCATION', 'NONE')], [])).toEqual([]);
  });

  it('draws the picked resource for a CUSTOMER_CHOICE requirement', () => {
    const rows = buildResourceRows(
      [requirement('ROOM', 'CUSTOMER_CHOICE')],
      [pick('ROOM', 'room-1')],
    );

    expect(rows).toEqual([
      {
        kind: 'picked',
        type: 'ROOM',
        requirementId: null,
        label: null,
        resourceId: 'room-1',
      },
    ]);
  });

  it('draws one row per requirement of a bundle, in the service order', () => {
    const rows = buildResourceRows(
      [
        requirement('ROOM', 'CUSTOMER_CHOICE', { id: 'req-room', label: null }),
        requirement('EQUIPMENT', 'CUSTOMER_CHOICE', { id: 'req-eq', label: 'Lighting kit' }),
        requirement('STAFF', 'AUTO_ANY', { id: 'req-staff', label: null }),
      ],
      [pick('EQUIPMENT', 'eq-1', 'req-eq', 'Lighting kit'), pick('ROOM', 'room-1', 'req-room')],
    );

    expect(rows).toEqual([
      {
        kind: 'picked',
        type: 'ROOM',
        requirementId: 'req-room',
        label: null,
        resourceId: 'room-1',
      },
      {
        kind: 'picked',
        type: 'EQUIPMENT',
        requirementId: 'req-eq',
        label: 'Lighting kit',
        resourceId: 'eq-1',
      },
      { kind: 'automatic', type: 'STAFF', requirementId: 'req-staff', label: null },
    ]);
  });

  it('marks an AUTO_FUNGIBLE_POOL requirement as automatic', () => {
    expect(buildResourceRows([requirement('EQUIPMENT', 'AUTO_FUNGIBLE_POOL')], [])).toEqual([
      { kind: 'automatic', type: 'EQUIPMENT', requirementId: null, label: null },
    ]);
  });

  it('gives two same-type requirements each its own pick by requirement id, whatever the order', () => {
    const rows = buildResourceRows(
      [
        requirement('EQUIPMENT', 'CUSTOMER_CHOICE', { id: 'req-kit', label: 'Lighting kit' }),
        requirement('EQUIPMENT', 'CUSTOMER_CHOICE', { id: 'req-camera', label: 'Studio camera' }),
      ],
      [
        pick('EQUIPMENT', 'camera-1', 'req-camera', 'Studio camera'),
        pick('EQUIPMENT', 'kit-1', 'req-kit', 'Lighting kit'),
      ],
    );

    expect(rows.map((row) => [row.requirementId, row.label, row.kind])).toEqual([
      ['req-kit', 'Lighting kit', 'picked'],
      ['req-camera', 'Studio camera', 'picked'],
    ]);
    expect(rows.map((row) => (row.kind === 'picked' ? row.resourceId : null))).toEqual([
      'kit-1',
      'camera-1',
    ]);
  });

  it('gives an exact-id pick to its own requirement before an id-less leftover of the same type', () => {
    const rows = buildResourceRows(
      [
        requirement('EQUIPMENT', 'CUSTOMER_CHOICE', { id: 'req-kit', label: 'Lighting kit' }),
        requirement('EQUIPMENT', 'CUSTOMER_CHOICE', { id: 'req-camera', label: 'Studio camera' }),
      ],
      [pick('EQUIPMENT', 'old-1'), pick('EQUIPMENT', 'camera-1', 'req-camera', 'Studio camera')],
    );

    expect(rows.map((row) => [row.requirementId, row.kind])).toEqual([
      ['req-kit', 'picked'],
      ['req-camera', 'picked'],
    ]);
    expect(rows.map((row) => (row.kind === 'picked' ? row.resourceId : null))).toEqual([
      'old-1',
      'camera-1',
    ]);
  });

  it('matches a pick that names no requirement by its type', () => {
    const rows = buildResourceRows(
      [requirement('ROOM', 'CUSTOMER_CHOICE', { id: 'req-room', label: 'Studio room' })],
      [pick('ROOM', 'room-1')],
    );

    expect(rows).toEqual([
      {
        kind: 'picked',
        type: 'ROOM',
        requirementId: 'req-room',
        label: 'Studio room',
        resourceId: 'room-1',
      },
    ]);
  });

  it('never gives a pick of another type to a requirement with no id', () => {
    const rows = buildResourceRows(
      [requirement('STAFF', 'CUSTOMER_CHOICE')],
      [pick('ROOM', 'room-1')],
    );

    expect(rows).toEqual([{ kind: 'automatic', type: 'STAFF', requirementId: null, label: null }]);
  });

  it('falls back to automatic when a CUSTOMER_CHOICE requirement has no stored pick', () => {
    expect(buildResourceRows([requirement('ROOM', 'CUSTOMER_CHOICE')], [])).toEqual([
      { kind: 'automatic', type: 'ROOM', requirementId: null, label: null },
    ]);
  });
});
