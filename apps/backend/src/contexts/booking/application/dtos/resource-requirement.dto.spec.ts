import {
  ResourceRequirementSchema,
  ServiceLegSchema,
  toResourceRequirementInput,
  toServiceLegInput,
} from './resource-requirement.dto';

const REQUIREMENT_ID = '0194b3a0-0000-7000-8000-000000000001';

describe('resource requirement inputs (TD72)', () => {
  it('leaves id and label absent when the request omitted them', () => {
    const dto = ResourceRequirementSchema.parse({ type: 'STAFF', selectionMode: 'AUTO_ANY' });

    const input = toResourceRequirementInput(dto);

    expect('id' in input).toBe(false);
    expect('label' in input).toBe(false);
  });

  it('keeps an explicit null label as null, distinct from an omitted one', () => {
    const dto = ResourceRequirementSchema.parse({
      type: 'STAFF',
      selectionMode: 'AUTO_ANY',
      label: null,
    });

    expect(toResourceRequirementInput(dto).label).toBeNull();
  });

  it('keeps the supplied id and a trimmed label', () => {
    const dto = ResourceRequirementSchema.parse({
      id: REQUIREMENT_ID,
      type: 'ROOM',
      selectionMode: 'AUTO_ANY',
      label: '  Studio  ',
    });

    const input = toResourceRequirementInput(dto);

    expect(input.id).toBe(REQUIREMENT_ID);
    expect(input.label).toBe('Studio');
  });

  it('carries each leg id, and its nested requirement inputs, without minting any', () => {
    const dto = ServiceLegSchema.parse({
      legIndex: 0,
      name: 'Sauna',
      durationMinutes: 20,
      resourceRequirements: [{ type: 'ROOM', selectionMode: 'AUTO_ANY' }],
      transitionGapAfterMinutes: 0,
    });

    const input = toServiceLegInput(dto);

    expect('id' in input).toBe(false);
    expect('id' in input.resourceRequirements[0]).toBe(false);
  });
});
