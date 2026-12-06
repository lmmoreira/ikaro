import type {
  HotsiteServiceResourceOptionsRequirement,
  HotsiteServiceResponse,
} from '@ikaro/types';
import { choiceRequirements, optionsForChoice } from './recurring-requirements';
import type { RecurringScheduleDraft } from './recurring-schedule-form';

// The resources the pattern form picks by itself once the options load: the first one offered for
// each group. null until the options are there.
export function preselectedResourceIds(
  service: HotsiteServiceResponse,
  options: readonly HotsiteServiceResourceOptionsRequirement[] | undefined,
): readonly (string | null)[] | null {
  if (options === undefined) return null;
  return choiceRequirements(service).map(
    (line) => optionsForChoice(options, line)[0]?.resourceId ?? null,
  );
}

// Whether the staff pattern form holds anything the staff member would have to pick again. The
// form opens with defaults, so every field is measured against them; the resources are measured
// against what the form preselects, because a pick it made itself is not an edit.
export function isStaffPatternDirty(
  draft: RecurringScheduleDraft,
  initialDraft: RecurringScheduleDraft,
  preselected: readonly (string | null)[] | null,
): boolean {
  const withoutResources = (value: RecurringScheduleDraft): string =>
    JSON.stringify({ ...value, resourceIds: [] });
  if (withoutResources(draft) !== withoutResources(initialDraft)) return true;
  // No resources yet means none was picked, by the form or by the user.
  if (draft.resourceIds.length === 0) return false;
  return (
    JSON.stringify(draft.resourceIds) !== JSON.stringify(preselected ?? initialDraft.resourceIds)
  );
}
