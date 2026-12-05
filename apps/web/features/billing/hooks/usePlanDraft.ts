import { useCallback, useState } from 'react';
import { selectionsEqual, type PlanSelection } from '../model/plan-selection';

// What the manager changed, and the baseline it was changed over. `null` means untouched: the rows
// show the baseline and follow it when the plan is read again.
interface DraftState {
  readonly selection: PlanSelection;
  readonly base: PlanSelection;
}

// A selection that was sent and committed, held on screen as the baseline until the plan is read
// again: the rows never flash back to the old plan between the save and the read, a read that fails
// leaves them in place, and discarding a later edit returns to what was committed. It is the baseline
// of the draft, not a state of it, so an edit over it is an ordinary edit. It ends by itself: it
// belongs to the plan read it was sent over (`baseline`), and a read that moves the baseline is the
// read it was waiting for.
interface HeldSelection {
  readonly baseline: PlanSelection;
  readonly selection: PlanSelection;
  readonly totalMinor: number;
}

function effectiveSelection(draft: DraftState | null, baseline: PlanSelection): PlanSelection {
  if (draft === null) return baseline;
  const untouched = selectionsEqual(draft.selection, draft.base);
  return draft.base !== baseline && untouched ? baseline : draft.selection;
}

export interface PlanDraft {
  readonly selection: PlanSelection;
  readonly dirty: boolean;
  // The monthly total the save committed, while its selection is held on screen; null otherwise.
  readonly heldTotalMinor: number | null;
  readonly edit: (change: (current: PlanSelection) => PlanSelection) => void;
  readonly revert: () => void;
  readonly markSaved: (sent: PlanSelection, totalMinor: number) => void;
}

export function usePlanDraft(planBaseline: PlanSelection): PlanDraft {
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [held, setHeld] = useState<HeldSelection | null>(null);
  const holding = held !== null && held.baseline === planBaseline ? held : null;
  const baseline = holding?.selection ?? planBaseline;
  const selection = effectiveSelection(draft, baseline);
  const edit = useCallback(
    (change: (current: PlanSelection) => PlanSelection) =>
      setDraft((previous) => {
        const current = effectiveSelection(previous, baseline);
        const keepsBase = previous !== null && current === previous.selection;
        const base = keepsBase ? previous.base : baseline;
        return { selection: change(current), base };
      }),
    [baseline],
  );
  const revert = useCallback(() => setDraft(null), []);
  // `planBaseline` is the plan read the save was sent over: the callback is the one of the render that sent it.
  const markSaved = useCallback(
    (sent: PlanSelection, totalMinor: number) => {
      setHeld({ baseline: planBaseline, selection: sent, totalMinor });
      setDraft(null);
    },
    [planBaseline],
  );
  const dirty = draft !== null && !selectionsEqual(selection, baseline);
  return { selection, dirty, heldTotalMinor: holding?.totalMinor ?? null, edit, revert, markSaved };
}
