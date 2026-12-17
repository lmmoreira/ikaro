import { CreateResourceRequirementProps, ResourceRequirement } from './resource-requirement';
import {
  ResourceRequirementInvalidError,
  ServiceLegInvalidError,
} from './errors/booking-service.error';
import { CreateServiceLegProps, ServiceLeg } from './service-leg';

// A requested leg: `id` and the nested requirements' `id`/`label` keep their presence (undefined is
// "not sent"), which the reconciliation below reads; ServiceLeg.create() sees only resolved values.
export interface ServiceLegInput extends Omit<CreateServiceLegProps, 'resourceRequirements'> {
  resourceRequirements: CreateResourceRequirementProps[];
}

// An edit keeps the identity of every requirement it does not remove (TD72). A input is matched to
// a stored requirement by its `id`; a input with no id (every client before the service form sends
// ids) is matched by type, which is unique per service/leg until TD72 Story 4 drops that
// constraint. A supplied id the service does not hold, or one supplied twice, is rejected: it is
// never trusted, because the table's primary key is the id alone.
export function reconcileRequirements(
  inputs: CreateResourceRequirementProps[],
  stored: ResourceRequirement[],
): ResourceRequirement[] {
  const storedById = new Map(stored.map((requirement) => [requirement.id, requirement]));
  const claimed = new Set<string>();
  for (const input of inputs) {
    if (input.id === undefined) continue;
    if (!storedById.has(input.id)) throw new ResourceRequirementInvalidError('unknown-id');
    if (claimed.has(input.id)) throw new ResourceRequirementInvalidError('duplicate-id');
    claimed.add(input.id);
  }
  return inputs.map((input) => {
    const match =
      input.id === undefined
        ? stored.find((s) => s.type === input.type && !claimed.has(s.id))
        : storedById.get(input.id);
    if (match) claimed.add(match.id);
    return ResourceRequirement.create({
      ...input,
      id: match?.id,
      label: input.label === undefined ? (match?.label ?? null) : input.label,
    });
  });
}

// Same rules for legs: by `id`, else by `legIndex` (a leg moved to another index needs its id),
// and each leg's requirements are reconciled against that leg's own stored requirements only, so a
// requirement id from another leg is unknown here.
export function reconcileLegs(inputs: ServiceLegInput[], stored: ServiceLeg[]): ServiceLeg[] {
  const storedById = new Map(stored.map((leg) => [leg.id, leg]));
  const claimed = new Set<string>();
  for (const input of inputs) {
    if (input.id === undefined) continue;
    if (!storedById.has(input.id)) throw new ServiceLegInvalidError('unknown-id');
    if (claimed.has(input.id)) throw new ServiceLegInvalidError('duplicate-id');
    claimed.add(input.id);
  }
  return inputs.map((input) => {
    const match =
      input.id === undefined
        ? stored.find((s) => s.legIndex === input.legIndex && !claimed.has(s.id))
        : storedById.get(input.id);
    if (match) claimed.add(match.id);
    return ServiceLeg.create({
      ...input,
      id: match?.id,
      resourceRequirements: reconcileRequirements(
        input.resourceRequirements,
        match?.resourceRequirements ?? [],
      ),
    });
  });
}
