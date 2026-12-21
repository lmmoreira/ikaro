import { describe, expect, it } from 'vitest';
import type { HotsiteServiceResourceOptionsRequirement } from '@ikaro/types';
import {
  findPick,
  holderOf,
  isRequirementPicked,
  orderPicks,
  orderRequirements,
  removeInvalidPicks,
  requirementsNeedingPick,
  setPick,
  toAvailabilitySelections,
} from './resource-picks';

const requirement = (
  overrides: Partial<HotsiteServiceResourceOptionsRequirement> = {},
): HotsiteServiceResourceOptionsRequirement => ({
  requirementId: 'requirement-1',
  label: null,
  serviceId: 's1',
  legIndex: null,
  resourceType: 'STAFF',
  selectionMode: 'CUSTOMER_CHOICE',
  requiredQuantity: 1,
  options: [
    { resourceId: 'r1', name: 'Ana' },
    { resourceId: 'r2', name: 'Bia' },
  ],
  ...overrides,
});

// The photo studio: a photographer plus two equipment requirements drawing on one pool.
const photographer = requirement({ requirementId: 'photographer', label: 'Fotógrafo' });
const kit = requirement({
  requirementId: 'kit',
  label: 'Kit de iluminação',
  resourceType: 'EQUIPMENT',
  options: [
    { resourceId: 'e1', name: 'Kit A' },
    { resourceId: 'e2', name: 'Kit B' },
  ],
});
const camera = requirement({
  requirementId: 'camera',
  label: 'Câmera do estúdio',
  resourceType: 'EQUIPMENT',
  options: [
    { resourceId: 'e1', name: 'Kit A' },
    { resourceId: 'e2', name: 'Kit B' },
  ],
});
const studio = [photographer, kit, camera];

describe('resource picks keyed by requirement', () => {
  it('keeps independent picks for two requirements of the same type', () => {
    const picks = setPick(setPick([], kit, 'e1', studio), camera, 'e2', studio);

    expect(findPick(picks, kit)).toBe('e1');
    expect(findPick(picks, camera)).toBe('e2');

    const changed = setPick(picks, kit, 'e2', studio);
    expect(findPick(changed, kit)).toBe('e2');
  });

  it('replaces the pick of the same requirement and keeps the others', () => {
    const picks = setPick(
      [
        { requirementId: 'photographer', resourceId: 'r1' },
        { requirementId: 'kit', resourceId: 'e1' },
      ],
      photographer,
      'r2',
      studio,
    );

    expect(picks).toEqual([
      { requirementId: 'kit', resourceId: 'e1' },
      { requirementId: 'photographer', resourceId: 'r2' },
    ]);
  });

  it('takes a resource from the sibling section of the same unit and leaves that section unpicked', () => {
    const picks = setPick([{ requirementId: 'camera', resourceId: 'e1' }], kit, 'e1', studio);

    expect(findPick(picks, kit)).toBe('e1');
    expect(isRequirementPicked(picks, camera)).toBe(false);
  });

  it('lets two sections over a pool of exactly their size swap their resources', () => {
    const start = [
      { requirementId: 'kit', resourceId: 'e1' },
      { requirementId: 'camera', resourceId: 'e2' },
    ];
    const afterKit = setPick(start, kit, 'e2', studio);
    const swapped = setPick(afterKit, camera, 'e1', studio);

    expect(findPick(swapped, kit)).toBe('e2');
    expect(findPick(swapped, camera)).toBe('e1');
  });

  it('does not take a resource across legs, services or types', () => {
    const leg0 = requirement({ requirementId: 'leg0', legIndex: 0, resourceType: 'ROOM' });
    const leg1 = requirement({ requirementId: 'leg1', legIndex: 1, resourceType: 'ROOM' });
    const otherService = requirement({ requirementId: 'other', serviceId: 's2' });
    const all = [leg0, leg1, otherService, photographer];
    const picks = [{ requirementId: 'leg0', resourceId: 'r1' }];

    expect(setPick(picks, leg1, 'r1', all)).toHaveLength(2);
    expect(setPick(picks, otherService, 'r1', all)).toHaveLength(2);
    expect(setPick(picks, photographer, 'r1', all)).toHaveLength(2);
  });

  it('names the sibling that holds a resource, within the unit only', () => {
    const picks = [{ requirementId: 'camera', resourceId: 'e1' }];
    const otherLeg = requirement({
      requirementId: 'kit-leg1',
      legIndex: 1,
      resourceType: 'EQUIPMENT',
    });

    expect(holderOf(picks, kit, 'e1', studio)).toBe(camera);
    expect(holderOf(picks, kit, 'e2', studio)).toBeUndefined();
    expect(holderOf(picks, camera, 'e1', studio)).toBeUndefined();
    expect(holderOf(picks, otherLeg, 'e1', [...studio, otherLeg])).toBeUndefined();
  });

  it('reports whether a requirement is picked', () => {
    const picks = [{ requirementId: 'kit', resourceId: 'e1' }];

    expect(isRequirementPicked(picks, kit)).toBe(true);
    expect(isRequirementPicked(picks, camera)).toBe(false);
  });

  it('drops a pick whose resource left its own requirement pool and keeps its sibling pick', () => {
    const narrowedKit = { ...kit, options: [{ resourceId: 'e2', name: 'Kit B' }] };
    const picks = [
      { requirementId: 'kit', resourceId: 'e1' },
      { requirementId: 'camera', resourceId: 'e1' },
    ];

    expect(removeInvalidPicks(picks, [photographer, narrowedKit, camera])).toEqual([
      { requirementId: 'camera', resourceId: 'e1' },
    ]);
  });

  it('drops a pick for a requirement that no longer exists', () => {
    expect(removeInvalidPicks([{ requirementId: 'gone', resourceId: 'e1' }], studio)).toEqual([]);
  });

  it('lists the requirements left without a valid pick', () => {
    const picks = [
      { requirementId: 'photographer', resourceId: 'r1' },
      { requirementId: 'kit', resourceId: 'gone' },
    ];

    expect(requirementsNeedingPick(picks, studio).map((req) => req.requirementId)).toEqual([
      'kit',
      'camera',
    ]);
  });
});

describe('order', () => {
  it('orders requirements by service, leg, type rank, then position', () => {
    const equipment = requirement({ requirementId: 'eq', resourceType: 'EQUIPMENT' });
    const room = requirement({ requirementId: 'room', resourceType: 'ROOM' });
    const staffLater = requirement({ requirementId: 'staff-b' });
    const staffFirst = requirement({ requirementId: 'staff-a' });
    const leg1 = requirement({ requirementId: 'leg1', legIndex: 1 });
    const second = requirement({ requirementId: 'second', serviceId: 's2' });

    const ordered = orderRequirements(
      [second, equipment, leg1, room, staffLater, staffFirst],
      ['s1', 's2'],
    );

    expect(ordered.map((req) => req.requirementId)).toEqual([
      'staff-b',
      'staff-a',
      'room',
      'eq',
      'leg1',
      'second',
    ]);
  });

  it('puts a service configured equipment-first behind its staff, by type rank', () => {
    expect(
      orderRequirements([kit, camera, photographer], ['s1']).map((r) => r.requirementId),
    ).toEqual(['photographer', 'kit', 'camera']);
  });

  it('orders the picks like the requirements and ignores services not in the basket', () => {
    const second = requirement({ requirementId: 'second', serviceId: 's2' });
    const picks = [
      { requirementId: 'second', resourceId: 'r1' },
      { requirementId: 'camera', resourceId: 'e2' },
      { requirementId: 'photographer', resourceId: 'r1' },
    ];

    expect(orderPicks(picks, [...studio, second], ['s1'])).toEqual([
      { requirementId: 'photographer', resourceId: 'r1' },
      { requirementId: 'camera', resourceId: 'e2' },
    ]);
    expect(
      orderPicks(picks, [...studio, second], ['s2', 's1']).map((p) => p.requirementId),
    ).toEqual(['second', 'photographer', 'camera']);
  });
});

describe('availability selections', () => {
  it('adds the service of the requirement to each pick and skips unknown requirements', () => {
    const second = requirement({ requirementId: 'second', serviceId: 's2' });

    expect(
      toAvailabilitySelections(
        [
          { requirementId: 'camera', resourceId: 'e1' },
          { requirementId: 'second', resourceId: 'r1' },
          { requirementId: 'gone', resourceId: 'r1' },
        ],
        [...studio, second],
      ),
    ).toEqual([
      { requirementId: 'camera', resourceId: 'e1', serviceId: 's1' },
      { requirementId: 'second', resourceId: 'r1', serviceId: 's2' },
    ]);
  });
});
