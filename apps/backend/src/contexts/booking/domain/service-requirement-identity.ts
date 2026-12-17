import { CreateResourceRequirementProps, ResourceRequirement } from './resource-requirement';
import {
  ResourceRequirementInvalidError,
  ServiceLegInvalidError,
} from './errors/booking-service.error';
import { CreateServiceLegProps, ServiceLeg } from './service-leg';

// A requested leg: `id` and the nested requirements' `id`/`label` keep their presence (undefined is
// "not sent"), which the reconciliation below reads; ServiceLeg.create() sees only resolved values.
export interface ServiceLegDraft extends Omit<CreateServiceLegProps, 'resourceRequirements'> {
  resourceRequirements: CreateResourceRequirementProps[];
}

// An edit keeps the identity of every requirement it does not remove (TD72). A draft is matched to
// a stored requirement by its `id`; a draft with no id (every client before the service form sends
// ids) is matched by type, which is unique per service/leg until TD72 Story 4 drops that
// constraint. A supplied id the service does not hold, or one supplied twice, is rejected: it is
// never trusted, because the table's primary key is the id alone.
export function reconcileRequirements(
  drafts: CreateResourceRequirementProps[],
  stored: ResourceRequirement[],
): ResourceRequirement[] {
  const storedById = new Map(stored.map((requirement) => [requirement.id, requirement]));
  const claimed = new Set<string>();
  for (const draft of drafts) {
    if (draft.id === undefined) continue;
    if (!storedById.has(draft.id)) throw new ResourceRequirementInvalidError('unknown-id');
    if (claimed.has(draft.id)) throw new ResourceRequirementInvalidError('duplicate-id');
    claimed.add(draft.id);
  }
  return drafts.map((draft) => {
    const match =
      draft.id === undefined
        ? stored.find((s) => s.type === draft.type && !claimed.has(s.id))
        : storedById.get(draft.id);
    if (match) claimed.add(match.id);
    return ResourceRequirement.create({
      ...draft,
      id: match?.id,
      label: draft.label === undefined ? (match?.label ?? null) : draft.label,
    });
  });
}

// Same rules for legs: by `id`, else by `legIndex` (a leg moved to another index needs its id),
// and each leg's requirements are reconciled against that leg's own stored requirements only, so a
// requirement id from another leg is unknown here.
export function reconcileLegs(drafts: ServiceLegDraft[], stored: ServiceLeg[]): ServiceLeg[] {
  const storedById = new Map(stored.map((leg) => [leg.id, leg]));
  const claimed = new Set<string>();
  for (const draft of drafts) {
    if (draft.id === undefined) continue;
    if (!storedById.has(draft.id)) throw new ServiceLegInvalidError('unknown-id');
    if (claimed.has(draft.id)) throw new ServiceLegInvalidError('duplicate-id');
    claimed.add(draft.id);
  }
  return drafts.map((draft) => {
    const match =
      draft.id === undefined
        ? stored.find((s) => s.legIndex === draft.legIndex && !claimed.has(s.id))
        : storedById.get(draft.id);
    if (match) claimed.add(match.id);
    return ServiceLeg.create({
      ...draft,
      id: match?.id,
      resourceRequirements: reconcileRequirements(
        draft.resourceRequirements,
        match?.resourceRequirements ?? [],
      ),
    });
  });
}
