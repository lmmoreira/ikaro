import { describe, expect, it } from 'vitest';
import type { HotsiteServiceResourceOptionsRequirement } from '@ikaro/types';
import { choiceRequirement, makeHotsiteService } from '@/test-utils';
import {
  isRecurringPatternDirty,
  preselectedResourceIds,
  resolveResourcePicks,
} from './recurring-pattern-dirty';
import type { RecurringScheduleDraft } from './recurring-schedule-form';

const INITIAL: RecurringScheduleDraft = {
  serviceId: 's-1',
  resourceIds: [],
  daysOfWeek: [],
  startTime: '09:00',
  startsOn: '2026-10-12',
  endsOn: '',
};

const SERVICE = makeHotsiteService({
  id: 's-1',
  resourceRequirements: [choiceRequirement('ROOM')],
});

const OPTIONS: HotsiteServiceResourceOptionsRequirement[] = [
  {
    requirementId: 'requirement-1',
    label: null,
    serviceId: 's-1',
    legIndex: null,
    resourceType: 'ROOM',
    selectionMode: 'CUSTOMER_CHOICE',
    requiredQuantity: 1,
    options: [
      { resourceId: 'room-a', name: 'Sala A' },
      { resourceId: 'room-b', name: 'Sala B' },
    ],
  },
];

describe('resolveResourcePicks', () => {
  it('keeps a current pick that is still offered', () => {
    expect(resolveResourcePicks(SERVICE, OPTIONS, ['room-b'])).toEqual(['room-b']);
  });

  it('replaces a pick that is no longer offered, or none, with the first option', () => {
    expect(resolveResourcePicks(SERVICE, OPTIONS, ['room-gone'])).toEqual(['room-a']);
    expect(resolveResourcePicks(SERVICE, OPTIONS, [])).toEqual(['room-a']);
  });
});

describe('preselectedResourceIds', () => {
  it('is null until the options are there', () => {
    expect(preselectedResourceIds(SERVICE, undefined)).toBeNull();
  });

  it('is the first option offered for each choice requirement of a blank form', () => {
    expect(preselectedResourceIds(SERVICE, OPTIONS)).toEqual(['room-a']);
  });

  it('is null for a group with nothing to offer', () => {
    expect(preselectedResourceIds(SERVICE, [{ ...OPTIONS[0]!, options: [] }])).toEqual([null]);
  });

  it('keeps the prefilled pick of a renewal that is not the first offered', () => {
    expect(preselectedResourceIds(SERVICE, OPTIONS, ['room-b'])).toEqual(['room-b']);
  });
});

describe('isRecurringPatternDirty', () => {
  it('is clean at the defaults the form opened with', () => {
    expect(isRecurringPatternDirty(INITIAL, INITIAL, null)).toBe(false);
  });

  it('is dirty when any other field differs, and clean again when it is reverted', () => {
    expect(isRecurringPatternDirty({ ...INITIAL, daysOfWeek: ['monday'] }, INITIAL, null)).toBe(
      true,
    );
    expect(isRecurringPatternDirty({ ...INITIAL, daysOfWeek: [] }, INITIAL, null)).toBe(false);
  });

  it('compares the weekdays as a set, not in array order', () => {
    const opened: RecurringScheduleDraft = { ...INITIAL, daysOfWeek: ['wednesday', 'monday'] };
    expect(
      isRecurringPatternDirty({ ...opened, daysOfWeek: ['monday', 'wednesday'] }, opened, null),
    ).toBe(false);
    expect(
      isRecurringPatternDirty({ ...opened, daysOfWeek: ['monday', 'friday'] }, opened, null),
    ).toBe(true);
  });

  it('treats the resources the form picked itself as clean', () => {
    expect(
      isRecurringPatternDirty({ ...INITIAL, resourceIds: ['room-a'] }, INITIAL, ['room-a']),
    ).toBe(false);
  });

  it('is dirty when the user picked a resource other than the preselected one', () => {
    expect(
      isRecurringPatternDirty({ ...INITIAL, resourceIds: ['room-b'] }, INITIAL, ['room-a']),
    ).toBe(true);
  });

  it('is clean for a draft with no resources yet, even when options are preselected', () => {
    expect(isRecurringPatternDirty(INITIAL, INITIAL, ['room-a'])).toBe(false);
  });

  it('is clean for a renewal whose prefilled resource is not the first offered', () => {
    const renewal = { ...INITIAL, resourceIds: ['room-b'] };
    const baseline = preselectedResourceIds(SERVICE, OPTIONS, renewal.resourceIds);
    expect(isRecurringPatternDirty(renewal, renewal, baseline)).toBe(false);
  });

  it('is dirty when a renewal user then picks another resource', () => {
    const renewal = { ...INITIAL, resourceIds: ['room-b'] };
    const baseline = preselectedResourceIds(SERVICE, OPTIONS, renewal.resourceIds);
    expect(
      isRecurringPatternDirty({ ...renewal, resourceIds: ['room-a'] }, renewal, baseline),
    ).toBe(true);
  });
});
