import { useState } from 'react';
import type {
  HotsiteServiceResourceOptionsRequirement,
  HotsiteServiceResponse,
} from '@ikaro/types';
import {
  isRecurringPatternDirty,
  preselectedResourceIds,
} from '@/features/booking/model/recurring-pattern-dirty';
import type { RecurringScheduleDraft } from '@/features/booking/model/recurring-schedule-form';

interface RecurringPatternDirtyInput {
  readonly service: HotsiteServiceResponse | null;
  readonly options: readonly HotsiteServiceResourceOptionsRequirement[] | undefined;
  readonly draft: RecurringScheduleDraft;
  /** The draft the form opened with: its defaults, or a renewal's prefill. */
  readonly initialDraft: RecurringScheduleDraft;
}

// Whether the pattern form holds unsaved edits. The resources the form picks itself are captured
// the first time the options of the opening service are known: a later refetch can reorder or drop
// options, and that must not turn the user's own pick into the baseline
// (docs/ENGINEERING_RULES_FRONTEND.md § What a guarded form measures its edits against).
export function useRecurringPatternDirty({
  service,
  options,
  draft,
  initialDraft,
}: RecurringPatternDirtyInput): boolean {
  const [preselected, setPreselected] = useState<readonly (string | null)[] | null>(null);
  if (preselected === null && service !== null && draft.serviceId === initialDraft.serviceId) {
    const offered = preselectedResourceIds(service, options, initialDraft.resourceIds);
    if (offered !== null) setPreselected(offered);
  }
  return isRecurringPatternDirty(draft, initialDraft, preselected);
}
