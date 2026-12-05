import { useCallback, useState } from 'react';
import { selectionsEqual, type PlanSelection } from '../model/plan-selection';

// What the manager changed, and the baseline it was changed over. `null` means untouched: the rows
// show the baseline and follow it when the plan is read again. `saved` marks a draft that was sent: it
// stays on screen until the re-read brings the same selection as the baseline, so the rows never flash
// back to the old plan between the save and the read.
interface DraftState {
  readonly selection: PlanSelection;
  readonly base: PlanSelection;
  readonly saved: boolean;
}

function effectiveSelection(draft: DraftState | null, baseline: PlanSelection): PlanSelection {
  if (draft === null) return baseline;
  const baselineMoved = draft.base !== baseline;
  const untouched = draft.saved || selectionsEqual(draft.selection, draft.base);
  return baselineMoved && untouched ? baseline : draft.selection;
}

export interface PlanDraft {
  readonly selection: PlanSelection;
  readonly dirty: boolean;
  readonly edit: (change: (current: PlanSelection) => PlanSelection) => void;
  readonly revert: () => void;
  readonly markSaved: () => void;
}

export function usePlanDraft(baseline: PlanSelection): PlanDraft {
  const [draft, setDraft] = useState<DraftState | null>(null);
  const selection = effectiveSelection(draft, baseline);
  const edit = useCallback(
    (change: (current: PlanSelection) => PlanSelection) =>
      setDraft((previous) => {
        const current = effectiveSelection(previous, baseline);
        const keepsBase = previous !== null && current === previous.selection;
        const base = keepsBase ? previous.base : baseline;
        return { selection: change(current), base, saved: false };
      }),
    [baseline],
  );
  const revert = useCallback(() => setDraft(null), []);
  const markSaved = useCallback(
    () => setDraft((previous) => (previous === null ? null : { ...previous, saved: true })),
    [],
  );
  const dirty = draft !== null && !draft.saved && !selectionsEqual(selection, baseline);
  return { selection, dirty, edit, revert, markSaved };
}
