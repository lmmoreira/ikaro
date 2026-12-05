import { useCallback, useState } from 'react';
import { selectionsEqual, type PlanSelection } from '../model/plan-selection';

// What the manager changed, and the baseline it was changed over. `null` means untouched: the rows
// show the baseline and follow it when the plan is read again. `saved` marks a draft that was sent,
// with the baseline it was sent over and the total the save committed: it stays on screen, and that
// total with it, until the plan is read again and the baseline moves, so the rows never flash back to
// the old plan between the save and the read, and a read that fails leaves the submitted rows in place.
interface SavedDraft {
  readonly baseline: PlanSelection;
  readonly totalMinor: number;
}

interface DraftState {
  readonly selection: PlanSelection;
  readonly base: PlanSelection;
  readonly saved: SavedDraft | null;
}

function effectiveSelection(draft: DraftState | null, baseline: PlanSelection): PlanSelection {
  if (draft === null) return baseline;
  // A sent draft is held until the baseline moves past the one it was sent over (the re-read).
  if (draft.saved !== null) return draft.saved.baseline === baseline ? draft.selection : baseline;
  const untouched = selectionsEqual(draft.selection, draft.base);
  return draft.base !== baseline && untouched ? baseline : draft.selection;
}

export interface PlanDraft {
  readonly selection: PlanSelection;
  readonly dirty: boolean;
  // The monthly total the save committed, while the sent selection is held on screen; null otherwise.
  readonly heldTotalMinor: number | null;
  readonly edit: (change: (current: PlanSelection) => PlanSelection) => void;
  readonly revert: () => void;
  readonly markSaved: (totalMinor: number) => void;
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
        return { selection: change(current), base, saved: null };
      }),
    [baseline],
  );
  const revert = useCallback(() => setDraft(null), []);
  // `baseline` is the one the save was sent over: the callback is the one of the render that sent it.
  const markSaved = useCallback(
    (totalMinor: number) =>
      setDraft((previous) =>
        previous === null ? null : { ...previous, saved: { baseline, totalMinor } },
      ),
    [baseline],
  );
  const held = draft?.saved?.baseline === baseline ? draft.saved : null;
  const dirty = draft !== null && draft.saved === null && !selectionsEqual(selection, baseline);
  return { selection, dirty, heldTotalMinor: held?.totalMinor ?? null, edit, revert, markSaved };
}
