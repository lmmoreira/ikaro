import type {
  HotsiteServiceResourceOptionsRequirement,
  HotsiteServiceResponse,
} from '@ikaro/types';

// Requirement fixtures for specs: a public service requirement always carries an id and a label.

type PublicRequirement = HotsiteServiceResponse['resourceRequirements'][number];

let requirementSequence = 0;

/** A public service requirement with a fresh, valid id (the id and label a pick or a recap line names). */
export function requirementOf(
  type: PublicRequirement['type'],
  selectionMode: PublicRequirement['selectionMode'],
  requiredQuantity = 1,
  label: string | null = null,
): PublicRequirement {
  requirementSequence += 1;
  return {
    requirementId: `30000000-0000-4000-8000-${String(requirementSequence).padStart(12, '0')}`,
    label,
    type,
    selectionMode,
    requiredQuantity,
  };
}

export function choiceRequirement(
  type: 'STAFF' | 'ROOM' | 'EQUIPMENT',
  label: string | null = null,
): PublicRequirement {
  return requirementOf(type, 'CUSTOMER_CHOICE', 1, label);
}

/** A requirement the system resolves every week (`AUTO_ANY` unless a pool is asked for). */
export function autoRequirement(
  type: 'STAFF' | 'ROOM' | 'EQUIPMENT',
  selectionMode: 'AUTO_ANY' | 'AUTO_FUNGIBLE_POOL' = 'AUTO_ANY',
  label: string | null = null,
): PublicRequirement {
  return requirementOf(type, selectionMode, 1, label);
}

/** The unrestricted default-location requirement an older service stores (mode `NONE`). */
export function storedLocationRequirement(): PublicRequirement {
  return requirementOf('LOCATION', 'NONE');
}

/**
 * The options-endpoint entry of one `CUSTOMER_CHOICE` requirement: the same requirement id and
 * label, so a pick or a join by id finds it (flat service unless `legIndex` is given).
 */
export function optionsEntryOf(
  requirement: PublicRequirement,
  options: readonly { resourceId: string; name: string }[],
  serviceId = '00000000-0000-0000-0000-000000000001',
  legIndex: number | null = null,
): HotsiteServiceResourceOptionsRequirement {
  return {
    requirementId: requirement.requirementId,
    label: requirement.label,
    serviceId,
    legIndex,
    resourceType: requirement.type,
    selectionMode: 'CUSTOMER_CHOICE',
    requiredQuantity: requirement.requiredQuantity,
    options: [...options],
  };
}
