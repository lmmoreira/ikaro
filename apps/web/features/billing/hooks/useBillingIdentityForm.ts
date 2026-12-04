import { useCallback, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { countrySpec, type CountrySpec } from '@ikaro/i18n';
import type { BillingIdentityReadyResponse } from '@ikaro/types';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { extractProblemDetailShape } from '@/shared/lib/api/errors';
import { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import { resolveApiErrorFeedback } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import {
  buildIdentityUpdate,
  identityErrorField,
  identityFieldLabel,
  isIdentityDirty,
  toFormValues,
  type AddressField,
  type IdentityErrors,
  type IdentityField,
  type IdentityFormValues,
  type IdentityMessages,
} from '../model/identity-form';
import { useUpdateBillingIdentity } from './useUpdateBillingIdentity';

export type IdentityFieldChange = Partial<Omit<IdentityFormValues, 'address'>>;

// What a field needs from the form's feedback: the aria wiring, the message and its id.
export type IdentityFieldWiring = Pick<
  ReturnType<typeof useFormFeedback>,
  'fieldProps' | 'fieldErrors' | 'fieldErrorId'
>;

// What the manager typed, and the loaded identity it was typed over: a re-read that arrives while the
// draft holds no change moves the form to the new identity, one that arrives over a real edit does not.
interface DraftState {
  readonly values: IdentityFormValues;
  readonly base: IdentityFormValues;
}

interface Draft {
  readonly values: IdentityFormValues;
  readonly dirty: boolean;
  readonly edit: (change: (current: IdentityFormValues) => IdentityFormValues) => void;
  readonly revert: () => void;
  // After a save: the form follows the saved identity again, unless the manager kept typing meanwhile.
  readonly settle: (submitted: DraftState) => void;
  readonly draft: DraftState | null;
}

function effectiveValues(draft: DraftState | null, baseline: IdentityFormValues) {
  if (draft === null) return baseline;
  const followsBaseline = draft.base !== baseline && !isIdentityDirty(draft.values, draft.base);
  return followsBaseline ? baseline : draft.values;
}

// `null` means untouched: the form shows the loaded identity and follows it when it is read again.
function useIdentityDraft(baseline: IdentityFormValues): Draft {
  const [draft, setDraft] = useState<DraftState | null>(null);
  const edit = useCallback(
    (change: (current: IdentityFormValues) => IdentityFormValues) =>
      setDraft((previous) => {
        const current = effectiveValues(previous, baseline);
        const keepsBase = previous !== null && current === previous.values;
        return { values: change(current), base: keepsBase ? previous.base : baseline };
      }),
    [baseline],
  );
  const revert = useCallback(() => setDraft(null), []);
  const settle = useCallback(
    (submitted: DraftState) => setDraft((current) => (current === submitted ? null : current)),
    [],
  );
  const values = effectiveValues(draft, baseline);
  return { values, dirty: isIdentityDirty(values, baseline), edit, revert, settle, draft };
}

function useIdentityMessages(): IdentityMessages {
  const t = useTranslations('dashboard.billing.identity.errors');
  return useCallback((key, params) => t(key, params), [t]);
}

function useOwnLabels() {
  const t = useTranslations('dashboard.billing.identity.fields');
  return useMemo(
    () => ({
      legalName: t('legalName'),
      billingEmail: t('billingEmail'),
      neighborhood: t('neighborhood'),
    }),
    [t],
  );
}

// The pane message: the save confirmation, or the refusal with the labels of the fields to fix.
function usePaneModel(model: FeedbackModel | null, invalidFields: string | null) {
  const t = useTranslations('dashboard.billing.identity.pane');
  return useMemo<FeedbackModel | null>(() => {
    if (model === null) return null;
    const testId = 'billing-identity-feedback';
    if (model.variant === 'success') return { ...model, body: t('savedBody'), testId };
    return { ...model, ...(invalidFields === null ? {} : { body: invalidFields }), testId };
  }, [invalidFields, model, t]);
}

// A refusal carries a code, never a field: the field comes from the code. No problem body at all (the
// network, a gateway) is the generic "could not save", with the form kept.
function useShowFailure(feedback: ReturnType<typeof useFormFeedback>) {
  const t = useTranslations('dashboard.billing.identity.pane');
  const locale = useResolvedLocale();
  const { setError, setFieldErrors } = feedback;
  return useCallback(
    (error: unknown) => {
      const shape = extractProblemDetailShape(error);
      if (shape?.code === undefined) return setError(t('saveFailed'));
      const { message: text } = resolveApiErrorFeedback(error, locale);
      setError(text);
      const field = identityErrorField(shape);
      if (field) setFieldErrors({ [field]: text });
    },
    [locale, setError, setFieldErrors, t],
  );
}

// What the form says after a save or a refused save, and how each field is marked: the pane message,
// the per-field errors and the list of the fields to fix.
function useIdentityFeedback(spec: CountrySpec) {
  const t = useTranslations('dashboard.billing.identity.pane');
  const feedback = useFormFeedback();
  const own = useOwnLabels();
  const [invalidFields, setInvalidFields] = useState<string | null>(null);
  const { clear, setError, setSuccess, setFieldErrors } = feedback;

  const reset = useCallback(() => {
    clear();
    setInvalidFields(null);
  }, [clear]);

  const showInvalid = useCallback(
    (errors: IdentityErrors) => {
      const fields = Object.keys(errors) as IdentityField[];
      setError(t('fixFields', { count: fields.length }));
      setInvalidFields(fields.map((field) => identityFieldLabel(field, spec, own)).join(', '));
      setFieldErrors(errors as Record<string, string>);
    },
    [own, setError, setFieldErrors, spec, t],
  );

  const showSaved = useCallback(() => setSuccess(t('savedTitle')), [setSuccess, t]);
  const showFailure = useShowFailure(feedback);
  const pane = usePaneModel(feedback.feedback, invalidFields);
  const { fieldProps, fieldErrors, fieldErrorId } = feedback;
  const wiring: IdentityFieldWiring = { fieldProps, fieldErrors, fieldErrorId };
  return { reset, showInvalid, showFailure, showSaved, pane, wiring };
}

interface SaveParams {
  readonly draft: Draft;
  readonly baseline: IdentityFormValues;
  readonly spec: CountrySpec;
  readonly feedback: ReturnType<typeof useIdentityFeedback>;
}

// Validate, send the patch, and say what happened. A save settles the draft only if the manager did
// not keep typing meanwhile (the draft is still the object that was sent).
function useIdentitySave({ draft, baseline, spec, feedback }: SaveParams) {
  const message = useIdentityMessages();
  const { mutateAsync, isPending } = useUpdateBillingIdentity();
  const { reset, showInvalid, showFailure, showSaved } = feedback;
  const { values, settle, draft: pending } = draft;

  const save = useCallback(async (): Promise<void> => {
    reset();
    const update = buildIdentityUpdate(values, baseline, spec, message);
    if (update.body === null) return showInvalid(update.errors);
    try {
      await mutateAsync(update.body);
    } catch (error) {
      return showFailure(error);
    }
    showSaved();
    if (pending !== null) settle(pending);
  }, [
    baseline,
    message,
    mutateAsync,
    pending,
    reset,
    settle,
    showFailure,
    showInvalid,
    showSaved,
    spec,
    values,
  ]);
  return { save, isPending };
}

// Every change starts from a clean pane: a message about the previous attempt does not outlive an edit.
function useIdentityChanges(draft: Draft, reset: () => void) {
  const { edit, revert: revertDraft } = draft;
  // Cancelar starts the address fieldset over (a new key), which ends a postal-code lookup in flight.
  const [revision, setRevision] = useState(0);
  const changeFields = useCallback(
    (change: IdentityFieldChange) => {
      reset();
      edit((current) => ({ ...current, ...change }));
    },
    [edit, reset],
  );
  const changeAddress = useCallback(
    (address: Readonly<Record<AddressField, string>>) => {
      reset();
      edit((current) => ({ ...current, address }));
    },
    [edit, reset],
  );
  const revert = useCallback(() => {
    reset();
    revertDraft();
    setRevision((current) => current + 1);
  }, [revertDraft, reset]);
  return { changeFields, changeAddress, revert, revision };
}

interface Params {
  readonly identity: BillingIdentityReadyResponse;
  // The billing country (`summary.countryCode`): its `CountrySpec` draws the form.
  readonly countryCode: string;
}

// The state of the "Dados de cobrança" form (UC-118): the values, the save and what the save leaves on
// screen. The rules are in `model/identity-form.ts`; the tab draws the pane from what this returns.
export function useBillingIdentityForm({ identity, countryCode }: Params) {
  const spec = useMemo(() => countrySpec(countryCode), [countryCode]);
  const baseline = useMemo(() => toFormValues(identity, spec), [identity, spec]);
  const draft = useIdentityDraft(baseline);
  const feedback = useIdentityFeedback(spec);
  const { save, isPending } = useIdentitySave({ draft, baseline, spec, feedback });
  const changes = useIdentityChanges(draft, feedback.reset);
  const { pane, wiring } = feedback;
  return {
    spec,
    values: draft.values,
    dirty: draft.dirty,
    isPending,
    pane,
    wiring,
    save,
    ...changes,
  };
}
