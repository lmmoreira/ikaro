import type { ResourceResponse, ResourceType } from '@ikaro/types';
import type { EditableRequirement } from './editable-service-items';

// The row operations the service form's flat checklist and every leg share (TD72 Story 5). A
// requirement list is one array, rendered and sent in this exact order: the backend names a failing
// row by its index in the submitted list (`resourceRequirements.<i>.<prop>`), so the form keeps
// no second ordering of its own.

// Mirrors the backend's per-type cap (TD72 Story 4); the backend stays the authority.
export const MAX_REQUIREMENTS_PER_TYPE = 4;
// Units (sum of required quantities) per service or leg; shown in a hint, enforced only by the backend.
export const MAX_REQUIREMENT_UNITS = 8;

// The order the backend ranks types when it stores a requirement's `position`, which is the order
// the customer pickers show them (migration 1748500000055 `TYPE_RANK_SQL`).
const TYPE_RANK: Record<ResourceType, number> = { LOCATION: 1, STAFF: 2, ROOM: 3, EQUIPMENT: 4 };

export interface RequirementRow {
  readonly requirement: EditableRequirement;
  // Index in the whole list: what the backend's `field` path counts.
  readonly index: number;
  // 1-based position among the rows of the same type, shown as "Equipment 2".
  readonly ordinal: number;
}

export type RequirementLabelError = 'required' | 'duplicate';

export function rowsOfType(
  requirements: readonly EditableRequirement[],
  type: ResourceType,
): RequirementRow[] {
  const rows: RequirementRow[] = [];
  requirements.forEach((requirement, index) => {
    if (requirement.type === type) rows.push({ requirement, index, ordinal: rows.length + 1 });
  });
  return rows;
}

export function canAddRequirement(
  requirements: readonly EditableRequirement[],
  type: ResourceType,
): boolean {
  return rowsOfType(requirements, type).length < MAX_REQUIREMENTS_PER_TYPE;
}

function newRequirement(type: ResourceType): EditableRequirement {
  return { type, selectionMode: 'AUTO_ANY', resourcePoolIds: null, requiredQuantity: 1 };
}

// A new row goes after the last row of its type; a type not in the list yet goes before the first
// row of a later type, so the saved order stays the type order whatever the manager ticks first.
export function addRequirement(
  requirements: readonly EditableRequirement[],
  type: ResourceType,
): EditableRequirement[] {
  const lastOfType = requirements.map((item) => item.type).lastIndexOf(type);
  const firstLater = requirements.findIndex((item) => TYPE_RANK[item.type] > TYPE_RANK[type]);
  let at = requirements.length;
  if (lastOfType >= 0) at = lastOfType + 1;
  else if (firstLater >= 0) at = firstLater;
  return [...requirements.slice(0, at), newRequirement(type), ...requirements.slice(at)];
}

export function removeRequirementAt(
  requirements: readonly EditableRequirement[],
  index: number,
): EditableRequirement[] {
  const remaining = requirements.filter((_, position) => position !== index);
  const type = requirements[index]?.type;
  const ofType = remaining.filter((item) => item.type === type);
  // A lone requirement shows no label field, so a blank label left on it could not be edited
  // away and the backend refuses a supplied blank: it becomes "no label".
  if (ofType.length !== 1 || ofType[0]?.label?.trim() !== '') return remaining;
  return remaining.map((item) => (item === ofType[0] ? { ...item, label: null } : item));
}

export function replaceRequirementAt(
  requirements: readonly EditableRequirement[],
  index: number,
  next: EditableRequirement,
): EditableRequirement[] {
  return requirements.map((item, position) => (position === index ? next : item));
}

// The type's checkbox: ticking adds the first row; unticking removes the lone row. A type that
// holds several rows is never unticked in one go (its checkbox is disabled), so no row is dropped
// silently.
export function toggleRequirementType(
  requirements: readonly EditableRequirement[],
  type: ResourceType,
  checked: boolean,
): EditableRequirement[] {
  const count = rowsOfType(requirements, type).length;
  if (checked) return count === 0 ? addRequirement(requirements, type) : [...requirements];
  if (count >= 2) return [...requirements];
  return requirements.filter((item) => item.type !== type);
}

function normalizedLabel(requirement: EditableRequirement): string {
  return (requirement.label ?? '').trim().toLowerCase();
}

// Required once the type repeats, unique per type (trimmed, case-insensitive): the same rule the
// backend enforces. A lone requirement needs no label.
export function labelErrorAt(
  requirements: readonly EditableRequirement[],
  index: number,
): RequirementLabelError | null {
  const requirement = requirements[index];
  if (!requirement) return null;
  const siblings = rowsOfType(requirements, requirement.type);
  if (siblings.length < 2) return null;
  const label = normalizedLabel(requirement);
  if (label === '') return 'required';
  const duplicated = siblings.some(
    (row) => row.index !== index && normalizedLabel(row.requirement) === label,
  );
  return duplicated ? 'duplicate' : null;
}

export function hasLabelError(requirements: readonly EditableRequirement[]): boolean {
  return requirements.some((_, index) => labelErrorAt(requirements, index) !== null);
}

// The `field` the backend puts on a failing row: `resourceRequirements.<i>.<prop>`, inside a leg
// `legs.<legIndex>.resourceRequirements.<i>.<prop>` (the leg's own `legIndex`, not its position in
// the submitted list).
export function requirementFieldPath(legIndex: number | null, index: number, prop: string): string {
  const prefix = legIndex === null ? '' : `legs.${legIndex}.`;
  return `${prefix}resourceRequirements.${index}.${prop}`;
}

const REQUIREMENT_FIELD = /^((?:legs\.\d+\.)?resourceRequirements\.\d+)\.(\w+)$/;

// The input an API error about a requirement row marks. The label and the quantity have their own
// inputs; any other property of the row (its id, its type, the cap) is shown on the row's label.
// null for a field that is not a requirement row.
export function requirementErrorTarget(field: string): string | null {
  const match = REQUIREMENT_FIELD.exec(field);
  if (!match) return null;
  const [, row, prop] = match;
  return prop === 'requiredQuantity' ? field : `${row}.label`;
}

function candidateIds(
  requirement: EditableRequirement,
  availableResources: readonly ResourceResponse[],
): Set<string> {
  const ofType = availableResources.filter((resource) => resource.type === requirement.type);
  const poolIds = requirement.resourcePoolIds;
  if (!poolIds || poolIds.length === 0) return new Set(ofType.map((resource) => resource.id));
  return new Set(ofType.filter((resource) => poolIds.includes(resource.id)).map((r) => r.id));
}

// A type alias, not an interface, so it is assignable to the message-values record.
export type CombinedDemandShortfall = {
  readonly demand: number;
  readonly candidates: number;
};

// A cheap necessary condition for a type that repeats: its rows together ask for more distinct
// resources than their pools hold in all (one resource fills only one requirement of a booking).
// The exact matching stays in the backend, which answers 422 for a shape this bound lets through.
export function combinedDemandShortfall(
  requirements: readonly EditableRequirement[],
  type: ResourceType,
  availableResources: readonly ResourceResponse[],
): CombinedDemandShortfall | null {
  const rows = rowsOfType(requirements, type);
  if (rows.length < 2) return null;
  const demand = rows.reduce((sum, row) => sum + row.requirement.requiredQuantity, 0);
  const union = new Set<string>();
  rows.forEach((row) => {
    candidateIds(row.requirement, availableResources).forEach((id) => union.add(id));
  });
  return demand > union.size ? { demand, candidates: union.size } : null;
}

export function hasCombinedDemandShortfall(
  requirements: readonly EditableRequirement[],
  availableResources: readonly ResourceResponse[],
): boolean {
  const types = new Set(requirements.map((item) => item.type));
  return [...types].some(
    (type) => combinedDemandShortfall(requirements, type, availableResources) !== null,
  );
}

export interface PoolOverlap {
  readonly resourceName: string;
  readonly otherOrdinal: number;
}

// The first resource one row's explicit pool shares with another row of the same type, for the
// informational note. An unset pool means "every resource of the type" and is not noted.
export function poolOverlapOf(
  requirements: readonly EditableRequirement[],
  index: number,
  availableResources: readonly ResourceResponse[],
): PoolOverlap | null {
  const requirement = requirements[index];
  if (!requirement || !requirement.resourcePoolIds?.length) return null;
  const mine = candidateIds(requirement, availableResources);
  for (const row of rowsOfType(requirements, requirement.type)) {
    if (row.index === index || !row.requirement.resourcePoolIds?.length) continue;
    const theirs = candidateIds(row.requirement, availableResources);
    const sharedId = [...mine].find((id) => theirs.has(id));
    const shared = availableResources.find((resource) => resource.id === sharedId);
    if (shared) return { resourceName: shared.name, otherOrdinal: row.ordinal };
  }
  return null;
}
