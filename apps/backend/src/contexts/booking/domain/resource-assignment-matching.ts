// One booking's requirement units against the resources that can fill them (TD72).
//
// A unit is one resource a requirement needs (a requirement with requiredQuantity 3 is three units).
// Inside one overlap group (the requirements of one flat line, or of one leg) every window starts at
// the same instant, so a resource can serve at most one unit: plain bipartite assignment with unit
// capacities is exact, and the answer does not depend on the order the units are tried in. That is
// what lets the availability read and the booking write agree: "a slot is offered" is exactly
// "an assignment exists".
//
// Preference: units are tried in the order given and each one prefers the candidates in the order
// given, so with no shared candidates every unit simply gets its first choice. A later unit takes a
// resource an earlier one holds only through an augmenting path, i.e. only when it has to.

export interface AssignmentUnit {
  // Unique per unit within the group (requirement id plus the unit's position).
  key: string;
  // Resource ids this unit can take, most preferred first.
  candidateIds: readonly string[];
}

export type AssignmentResult =
  { assigned: true; byUnitKey: Map<string, string> } | { assigned: false; failedUnitKey: string };

// True when no resource appears among the candidates of two different units: matching can then not
// change the outcome, and the caller keeps its original, per-requirement path.
export function haveDisjointCandidates(groups: readonly (readonly string[])[]): boolean {
  const seen = new Set<string>();
  for (const ids of groups) {
    for (const id of new Set(ids)) {
      if (seen.has(id)) return false;
      seen.add(id);
    }
  }
  return true;
}

export function assignUnits(units: readonly AssignmentUnit[]): AssignmentResult {
  const unitHolding = new Map<string, number>(); // resource id -> index of the unit holding it
  const candidatesByUnit = units.map((unit) => [...new Set(unit.candidateIds)]);

  // A free candidate always wins over taking one from another unit, so an earlier unit is only
  // moved when the later one has no free choice left.
  const tryAssign = (unitIndex: number, visited: Set<string>): boolean => {
    const free = candidatesByUnit[unitIndex].find((id) => !unitHolding.has(id));
    if (free !== undefined) {
      unitHolding.set(free, unitIndex);
      return true;
    }
    for (const resourceId of candidatesByUnit[unitIndex]) {
      if (visited.has(resourceId)) continue;
      visited.add(resourceId);
      if (tryAssign(unitHolding.get(resourceId)!, visited)) {
        unitHolding.set(resourceId, unitIndex);
        return true;
      }
    }
    return false;
  };

  for (let index = 0; index < units.length; index++) {
    if (!tryAssign(index, new Set())) return { assigned: false, failedUnitKey: units[index].key };
  }
  const byUnitKey = new Map<string, string>();
  for (const [resourceId, unitIndex] of unitHolding) {
    byUnitKey.set(units[unitIndex].key, resourceId);
  }
  return { assigned: true, byUnitKey };
}
