import type {
  HotsiteServiceResourceOptionsRequirement,
  HotsiteServiceResponse,
} from '@ikaro/types';
import { choiceRequirements, optionsForChoice } from './recurring-requirements';
import type { RecurringScheduleDraft } from './recurring-schedule-form';

// What the pattern form picks for every customer-chosen group once the options are there: a current
// pick that is still offered stays, anything else becomes the first option offered. The auto-picker
// (`useResourcePicks`) writes this into the draft, and the dirty baseline is computed with the same
// rule, so the two can never disagree about what the form picked by itself.
export function resolveResourcePicks(
  service: HotsiteServiceResponse,
  options: readonly HotsiteServiceResourceOptionsRequirement[],
  current: readonly (string | null)[],
): (string | null)[] {
  return choiceRequirements(service).map((line) => {
    const offered = optionsForChoice(options, line);
    const pick = current[line.choiceIndex] ?? null;
    if (pick !== null && offered.some((option) => option.resourceId === pick)) return pick;
    return offered[0]?.resourceId ?? null;
  });
}

// The resources the pattern form holds by itself once the options load, measured from the draft it
// opened with: the first offered option for a blank form, the prefilled pick of a renewal when it
// is still offered. null until the options are there.
export function preselectedResourceIds(
  service: HotsiteServiceResponse,
  options: readonly HotsiteServiceResourceOptionsRequirement[] | undefined,
  openingResourceIds: readonly (string | null)[] = [],
): readonly (string | null)[] | null {
  if (options === undefined) return null;
  return resolveResourcePicks(service, options, openingResourceIds);
}

// Whether the pattern form holds anything the user would have to pick again. The form opens with
// defaults, so every field is measured against them; the resources are measured against what the
// form preselects, because a pick it made itself is not an edit.
export function isRecurringPatternDirty(
  draft: RecurringScheduleDraft,
  initialDraft: RecurringScheduleDraft,
  preselected: readonly (string | null)[] | null,
): boolean {
  // The weekday picker rebuilds its value in option order, so a stored schedule in another order
  // would read as edited after a toggle off and on: the weekdays are a set, the resources are not.
  const withoutResources = (value: RecurringScheduleDraft): string =>
    JSON.stringify({
      ...value,
      daysOfWeek: [...value.daysOfWeek].sort((a, b) => a.localeCompare(b)),
      resourceIds: [],
    });
  if (withoutResources(draft) !== withoutResources(initialDraft)) return true;
  // No resources yet means none was picked, by the form or by the user.
  if (draft.resourceIds.length === 0) return false;
  return (
    JSON.stringify(draft.resourceIds) !== JSON.stringify(preselected ?? initialDraft.resourceIds)
  );
}
