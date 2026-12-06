import { describe, expect, it } from 'vitest';
import type { HotsiteServiceResourceOptionsRequirement } from '@ikaro/types';
import { choiceRequirement, makeHotsiteService } from '@/test-utils';
import { isStaffPatternDirty, preselectedResourceIds } from './recurring-staff-dirty';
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

describe('preselectedResourceIds', () => {
  it('is null until the options are there', () => {
    expect(preselectedResourceIds(SERVICE, undefined)).toBeNull();
  });

  it('is the first option offered for each choice requirement', () => {
    expect(preselectedResourceIds(SERVICE, OPTIONS)).toEqual(['room-a']);
  });

  it('is null for a group with nothing to offer', () => {
    expect(preselectedResourceIds(SERVICE, [{ ...OPTIONS[0]!, options: [] }])).toEqual([null]);
  });
});

describe('isStaffPatternDirty', () => {
  it('is clean at the defaults the form opened with', () => {
    expect(isStaffPatternDirty(INITIAL, INITIAL, null)).toBe(false);
  });

  it('is dirty when any other field differs, and clean again when it is reverted', () => {
    expect(isStaffPatternDirty({ ...INITIAL, daysOfWeek: ['monday'] }, INITIAL, null)).toBe(true);
    expect(isStaffPatternDirty({ ...INITIAL, daysOfWeek: [] }, INITIAL, null)).toBe(false);
  });

  it('treats the resources the form picked itself as clean', () => {
    expect(isStaffPatternDirty({ ...INITIAL, resourceIds: ['room-a'] }, INITIAL, ['room-a'])).toBe(
      false,
    );
  });

  it('is dirty when the user picked a resource other than the preselected one', () => {
    expect(isStaffPatternDirty({ ...INITIAL, resourceIds: ['room-b'] }, INITIAL, ['room-a'])).toBe(
      true,
    );
  });

  it('is clean for a draft with no resources yet, even when options are preselected', () => {
    expect(isStaffPatternDirty(INITIAL, INITIAL, ['room-a'])).toBe(false);
  });
});
