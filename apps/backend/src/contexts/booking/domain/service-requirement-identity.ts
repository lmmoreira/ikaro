import { CreateResourceRequirementProps, ResourceRequirement } from './resource-requirement';
import {
  ResourceRequirementInvalidError,
  ServiceLegInvalidError,
} from './errors/booking-service.error';
import { ResourceRequirementSetInvalidError } from './errors/resource-requirement-set.error';
import { ResourceType } from './resource.types';
import { CreateServiceLegProps, ServiceLeg } from './service-leg';

// A requested leg: `id` and the nested requirements' `id`/`label` keep their presence (undefined is
// "not sent"), which the reconciliation below reads; ServiceLeg.create() sees only resolved values.
export interface ServiceLegInput extends Omit<CreateServiceLegProps, 'resourceRequirements'> {
  resourceRequirements: CreateResourceRequirementProps[];
}

// An edit keeps the identity of every requirement it does not remove (TD72). An input is matched
// to a stored requirement by its `id`; an input with no id (every client before the service form
// sends ids) is matched by type while the service has one requirement of that type. A supplied id
// the service does not hold, or one supplied twice, is rejected: it is never trusted, because the
// table's primary key is the id alone.
//
// With several stored requirements of one type, a type match would hand an id (and its label and
// picks) to whichever row came first, so an id-less input never matches there. It is a NEW
// requirement when the same request names stored ones of that type by id (the form adds a row this
// way), and an `id-required` rejection when the request names none of them (a client that cannot
// tell the rows apart is rewriting the list blind). `fieldPrefix` is the list's path in the body.
export function reconcileRequirements(
  inputs: CreateResourceRequirementProps[],
  stored: ResourceRequirement[],
  fieldPrefix = 'resourceRequirements',
): ResourceRequirement[] {
  const storedById = new Map(stored.map((requirement) => [requirement.id, requirement]));
  const claimed = new Set<string>();
  const typesNamedById = new Set<ResourceType>();
  for (const input of inputs) {
    if (input.id === undefined) continue;
    const storedRequirement = storedById.get(input.id);
    if (!storedRequirement) throw new ResourceRequirementInvalidError('unknown-id');
    if (claimed.has(input.id)) throw new ResourceRequirementInvalidError('duplicate-id');
    claimed.add(input.id);
    typesNamedById.add(storedRequirement.type);
  }
  return inputs.map((input, index) => {
    const match = findMatch(input, index, {
      stored,
      storedById,
      claimed,
      typesNamedById,
      fieldPrefix,
    });
    if (match) claimed.add(match.id);
    return ResourceRequirement.create({
      ...input,
      id: match?.id,
      label: input.label === undefined ? (match?.label ?? null) : input.label,
    });
  });
}

interface MatchContext {
  stored: ResourceRequirement[];
  storedById: Map<string, ResourceRequirement>;
  claimed: Set<string>;
  typesNamedById: Set<ResourceType>;
  fieldPrefix: string;
}

function findMatch(
  input: CreateResourceRequirementProps,
  index: number,
  context: MatchContext,
): ResourceRequirement | undefined {
  if (input.id !== undefined) return context.storedById.get(input.id);
  const sameType = context.stored.filter((s) => s.type === input.type);
  if (sameType.length < 2) return sameType.find((s) => !context.claimed.has(s.id));
  if (context.typesNamedById.has(input.type)) return undefined;
  throw new ResourceRequirementSetInvalidError('id-required', `${context.fieldPrefix}.${index}.id`);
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
        `legs.${input.legIndex}.resourceRequirements`,
      ),
    });
  });
}
