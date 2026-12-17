import {
  ResourceRequirementSchema,
  ServiceLegSchema,
  toResourceRequirementDraft,
  toServiceLegDraft,
} from './resource-requirement.dto';

const REQUIREMENT_ID = '0194b3a0-0000-7000-8000-000000000001';

describe('resource requirement drafts (TD72)', () => {
  it('leaves id and label absent when the request omitted them', () => {
    const dto = ResourceRequirementSchema.parse({ type: 'STAFF', selectionMode: 'AUTO_ANY' });

    const draft = toResourceRequirementDraft(dto);

    expect('id' in draft).toBe(false);
    expect('label' in draft).toBe(false);
  });

  it('keeps an explicit null label as null, distinct from an omitted one', () => {
    const dto = ResourceRequirementSchema.parse({
      type: 'STAFF',
      selectionMode: 'AUTO_ANY',
      label: null,
    });

    expect(toResourceRequirementDraft(dto).label).toBeNull();
  });

  it('keeps the supplied id and a trimmed label', () => {
    const dto = ResourceRequirementSchema.parse({
      id: REQUIREMENT_ID,
      type: 'ROOM',
      selectionMode: 'AUTO_ANY',
      label: '  Studio  ',
    });

    const draft = toResourceRequirementDraft(dto);

    expect(draft.id).toBe(REQUIREMENT_ID);
    expect(draft.label).toBe('Studio');
  });

  it('carries each leg id, and its nested requirement drafts, without minting any', () => {
    const dto = ServiceLegSchema.parse({
      legIndex: 0,
      name: 'Sauna',
      durationMinutes: 20,
      resourceRequirements: [{ type: 'ROOM', selectionMode: 'AUTO_ANY' }],
      transitionGapAfterMinutes: 0,
    });

    const draft = toServiceLegDraft(dto);

    expect('id' in draft).toBe(false);
    expect('id' in draft.resourceRequirements[0]).toBe(false);
  });
});
