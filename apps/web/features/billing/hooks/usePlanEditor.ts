import { useCallback, useMemo } from 'react';
import type {
  BillingPlanFeatureDto,
  BillingPlanPreviewResponse,
  BillingPlanReadyResponse,
  BillingSummaryReadyResponse,
  ChatbotTier,
} from '@ikaro/types';
import type { BillingFormatters } from '../model/billing-format';
import {
  baselineSelection,
  planFingerprint,
  selectionIssues,
  setChatbotTier,
  toggleFeature,
  toRequestBody,
} from '../model/plan-selection';
import { usePlanDraft, type PlanDraft } from './usePlanDraft';
import { usePlanOutcome } from './usePlanOutcome';
import { usePlanPreview } from './usePlanPreview';
import { useSavePlan } from './useSavePlan';

interface PlanEditorParams {
  readonly plan: BillingPlanReadyResponse;
  // The subscription as the page last read it: the payment state a quote is priced over.
  readonly summary: BillingSummaryReadyResponse;
  // The plan cannot be changed now (a read-only reason, or a payment waiting for confirmation).
  readonly readOnly: boolean;
  readonly f: BillingFormatters;
}

type Outcome = ReturnType<typeof usePlanOutcome>;

// The edits of the rows. Every edit starts from a clean pane: a message about the previous attempt
// does not outlive a change.
function useRowEdits(plan: BillingPlanReadyResponse, draft: PlanDraft, outcome: Outcome) {
  const { edit, revert: revertDraft } = draft;
  const { clear } = outcome;
  const toggle = useCallback(
    (feature: BillingPlanFeatureDto) => {
      clear();
      edit((current) => toggleFeature(current, feature));
    },
    [clear, edit],
  );
  const setTier = useCallback(
    (tier: ChatbotTier) => {
      clear();
      edit((current) => setChatbotTier(current, tier, plan.features));
    },
    [clear, edit, plan],
  );
  const revert = useCallback(() => {
    clear();
    revertDraft();
  }, [clear, revertDraft]);
  return { toggle, setTier, revert };
}

// Send the selection and say what happened. The draft is marked saved only on success, and it stays on
// screen until the plan is read again; a refusal keeps the selection.
function useSaveAction(
  plan: BillingPlanReadyResponse,
  draft: PlanDraft,
  outcome: Outcome,
  quote: BillingPlanPreviewResponse | null,
) {
  const { mutateAsync, isPending } = useSavePlan();
  const { selection, markSaved } = draft;
  const { clear, showSaved, showFailed } = outcome;
  const needsConfirm = plan.trial.active && !plan.trial.planConfirmed;
  const save = useCallback(async (): Promise<void> => {
    clear();
    try {
      const result = await mutateAsync(toRequestBody(selection, plan.features));
      markSaved(selection, result.newTotalMinor);
      showSaved(result, needsConfirm && result.planConfirmedAt !== null, quote);
    } catch (error) {
      showFailed(error);
    }
  }, [clear, markSaved, mutateAsync, needsConfirm, plan, quote, selection, showFailed, showSaved]);
  return { save, isPending, needsConfirm };
}

// The state of the Plano tab (UC-136): the selection being edited over the loaded plan, its quote,
// the save and what the pane says about it. Rows are locked while a save is out, so what was sent is
// what the draft settles on.
export function usePlanEditor({ plan, summary, readOnly, f }: PlanEditorParams) {
  const baseline = useMemo(() => baselineSelection(plan), [plan]);
  const draft = usePlanDraft(baseline);
  const { selection, dirty } = draft;
  const issues = useMemo(() => selectionIssues(selection, plan.features), [plan, selection]);
  // A clean selection needs no quote (the total is the plan's own), and one the page knows the server
  // refuses (empty, an unmet dependency) is not sent.
  const body = useMemo(
    () => (dirty && !issues.any ? toRequestBody(selection, plan.features) : null),
    [dirty, issues, plan, selection],
  );
  const preview = usePlanPreview(body, planFingerprint(plan, summary));
  const outcome = usePlanOutcome(f);
  const edits = useRowEdits(plan, draft, outcome);
  const { save, isPending, needsConfirm } = useSaveAction(plan, draft, outcome, preview.quote);
  const locked = readOnly || isPending;
  // A changed selection is saved against its own quote; an untouched one only to confirm the trial.
  const canSave = !locked && !issues.any && (dirty ? preview.quote !== null : needsConfirm);
  return {
    selection,
    dirty,
    // The monthly total of the plan on screen: what the last save committed while its rows are held
    // waiting for the plan to be read again, else the plan's own.
    savedTotalMinor: draft.heldTotalMinor ?? plan.totalMinor,
    issues,
    preview,
    outcome,
    needsConfirm,
    locked,
    canSave,
    isPending,
    save,
    ...edits,
  };
}
