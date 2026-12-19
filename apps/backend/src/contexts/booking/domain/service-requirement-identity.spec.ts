import {
  ResourceRequirementInvalidError,
  ServiceLegInvalidError,
} from './errors/booking-service.error';
import { ResourceRequirement } from './resource-requirement';
import { ResourceRequirementSetInvalidError } from './errors/resource-requirement-set.error';
import { ResourceType } from './resource.types';
import { ServiceLeg } from './service-leg';
import { reconcileLegs, reconcileRequirements } from './service-requirement-identity';

const staff = ResourceRequirement.create({
  id: 'req-staff',
  label: 'Photographer',
  type: ResourceType.STAFF,
  selectionMode: 'AUTO_ANY',
});
const equipment = ResourceRequirement.create({
  id: 'req-equipment',
  type: ResourceType.EQUIPMENT,
  selectionMode: 'CUSTOMER_CHOICE',
});

describe('reconcileRequirements()', () => {
  it('keeps the id of a requirement matched by its supplied id, even when its pool changes', () => {
    const [result] = reconcileRequirements(
      [
        {
          id: 'req-staff',
          type: ResourceType.STAFF,
          selectionMode: 'AUTO_ANY',
          resourcePoolIds: ['a'],
        },
      ],
      [staff, equipment],
    );
    expect(result.id).toBe('req-staff');
    expect(result.resourcePoolIds).toEqual(['a']);
  });

  it('matches an id-less item to the stored requirement of the same type (a legacy client)', () => {
    const [result] = reconcileRequirements(
      [{ type: ResourceType.EQUIPMENT, selectionMode: 'AUTO_ANY' }],
      [staff, equipment],
    );
    expect(result.id).toBe('req-equipment');
  });

  it('mints a new id for a type the service did not hold, and a re-added type gets a new id', () => {
    const [added] = reconcileRequirements(
      [{ type: ResourceType.ROOM, selectionMode: 'AUTO_ANY' }],
      [staff],
    );
    expect(added.id).not.toBe('req-staff');
    const [readded] = reconcileRequirements(
      [{ type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' }],
      [],
    );
    expect(readded.id).not.toBe('req-staff');
  });

  it('keeps the stored label when the label is omitted, clears it on null, replaces it on a string', () => {
    const base = { id: 'req-staff', type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' } as const;
    expect(reconcileRequirements([base], [staff])[0].label).toBe('Photographer');
    expect(reconcileRequirements([{ ...base, label: null }], [staff])[0].label).toBeNull();
    expect(reconcileRequirements([{ ...base, label: 'Camera op' }], [staff])[0].label).toBe(
      'Camera op',
    );
  });

  it('rejects an id the service does not hold, and an id supplied twice', () => {
    expect(() =>
      reconcileRequirements(
        [{ id: 'someone-elses', type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' }],
        [staff],
      ),
    ).toThrow(ResourceRequirementInvalidError);
    expect(() =>
      reconcileRequirements(
        [
          { id: 'req-staff', type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
          { id: 'req-staff', type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
        ],
        [staff],
      ),
    ).toThrow(ResourceRequirementInvalidError);
  });

  it('does not match an id-less item to a requirement another item claimed by id', () => {
    const result = reconcileRequirements(
      [
        { id: 'req-staff', type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
        { type: ResourceType.STAFF, selectionMode: 'AUTO_ANY' },
      ],
      [staff],
    );
    expect(result[0].id).toBe('req-staff');
    expect(result[1].id).not.toBe('req-staff');
  });
});

describe('reconcileRequirements() with several requirements of one type (TD72)', () => {
  const kit = ResourceRequirement.create({
    id: 'req-kit',
    label: 'Lighting kit',
    type: ResourceType.EQUIPMENT,
    selectionMode: 'CUSTOMER_CHOICE',
  });
  const camera = ResourceRequirement.create({
    id: 'req-camera',
    label: 'Camera',
    type: ResourceType.EQUIPMENT,
    selectionMode: 'CUSTOMER_CHOICE',
  });
  const item = (id?: string, label?: string) => ({
    id,
    label,
    type: ResourceType.EQUIPMENT,
    selectionMode: 'CUSTOMER_CHOICE' as const,
  });

  it('keeps ids and labels when the rows are sent by id in another order', () => {
    const result = reconcileRequirements([item('req-camera'), item('req-kit')], [kit, camera]);

    expect(result.map((r) => [r.id, r.label])).toEqual([
      ['req-camera', 'Camera'],
      ['req-kit', 'Lighting kit'],
    ]);
  });

  it('adds a new requirement when the request names the stored ones by id and one row has none', () => {
    const result = reconcileRequirements(
      [item('req-kit'), item('req-camera'), item(undefined, 'Tripod')],
      [kit, camera],
    );

    expect(result[2].id).not.toBe('req-kit');
    expect(result[2].id).not.toBe('req-camera');
    expect(result[2].label).toBe('Tripod');
  });

  it('rejects id-less rows of a type the service holds twice, naming the first such row', () => {
    let thrown: unknown;
    try {
      reconcileRequirements([item(), item()], [kit, camera], 'legs.2.resourceRequirements');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(ResourceRequirementSetInvalidError);
    expect((thrown as ResourceRequirementSetInvalidError).field).toBe(
      'legs.2.resourceRequirements.0.id',
    );
  });

  it('still rejects a supplied id the service does not hold and one supplied twice', () => {
    expect(() => reconcileRequirements([item('nope')], [kit, camera])).toThrow(
      ResourceRequirementInvalidError,
    );
    expect(() => reconcileRequirements([item('req-kit'), item('req-kit')], [kit, camera])).toThrow(
      ResourceRequirementInvalidError,
    );
  });
});

describe('reconcileLegs()', () => {
  const leg0 = ServiceLeg.create({
    id: 'leg-0',
    legIndex: 0,
    name: 'Prep',
    durationMinutes: 20,
    resourceRequirements: [staff],
  });
  const leg1 = ServiceLeg.create({
    id: 'leg-1',
    legIndex: 1,
    name: 'Shoot',
    durationMinutes: 30,
    resourceRequirements: [equipment],
  });
  const input = (id: string | undefined, legIndex: number, type: ResourceType, reqId?: string) => ({
    id,
    legIndex,
    name: `Leg ${legIndex}`,
    durationMinutes: 20,
    resourceRequirements: [{ id: reqId, type, selectionMode: 'AUTO_ANY' as const }],
  });

  it('keeps leg and nested requirement ids for id-less legs matched by legIndex', () => {
    const [a, b] = reconcileLegs(
      [input(undefined, 0, ResourceType.STAFF), input(undefined, 1, ResourceType.EQUIPMENT)],
      [leg0, leg1],
    );
    expect(a.id).toBe('leg-0');
    expect(a.resourceRequirements[0].id).toBe('req-staff');
    expect(b.id).toBe('leg-1');
    expect(b.resourceRequirements[0].id).toBe('req-equipment');
  });

  it('moves a leg to another index when it is sent by id', () => {
    const [moved] = reconcileLegs(
      [input('leg-0', 5, ResourceType.STAFF), input('leg-1', 1, ResourceType.EQUIPMENT)],
      [leg0, leg1],
    );
    expect(moved.id).toBe('leg-0');
    expect(moved.legIndex).toBe(5);
    expect(moved.resourceRequirements[0].id).toBe('req-staff');
  });

  it('treats an id-less leg at a new index as a new leg with new nested ids', () => {
    const [created] = reconcileLegs([input(undefined, 7, ResourceType.STAFF)], [leg0, leg1]);
    expect(created.id).not.toBe('leg-0');
    expect(created.resourceRequirements[0].id).not.toBe('req-staff');
  });

  it('rejects a leg id the service does not hold and a requirement id of another leg', () => {
    expect(() => reconcileLegs([input('nope', 0, ResourceType.STAFF)], [leg0])).toThrow(
      ServiceLegInvalidError,
    );
    expect(() =>
      reconcileLegs([input('leg-0', 0, ResourceType.STAFF, 'req-equipment')], [leg0, leg1]),
    ).toThrow(ResourceRequirementInvalidError);
  });

  it('rejects a leg id supplied twice', () => {
    expect(() =>
      reconcileLegs(
        [input('leg-0', 0, ResourceType.STAFF), input('leg-0', 1, ResourceType.STAFF)],
        [leg0],
      ),
    ).toThrow(ServiceLegInvalidError);
  });
});
