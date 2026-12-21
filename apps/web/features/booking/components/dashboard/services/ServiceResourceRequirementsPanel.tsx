'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ResourceType, ResourceRequirementItem } from '@ikaro/types';
import { useResources } from '@/features/booking/hooks/useResources';
import {
  useUpdateService,
  useUpdateServiceLegs,
  useUpdateServiceResourceRequirements,
} from '@/features/booking/services/useServices';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import { resolveApiErrorFeedback } from '@/shared/lib/i18n/resolve-error-message';
import {
  normalizeLegsResourcePoolIds,
  normalizeResourcePoolIds,
} from './resource-pool-normalization';
import { hasUnsatisfiableRequirement } from './resource-requirement-quantity';
import type { ServiceTabActionChange } from '@/features/booking/types/service';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { useRegisterTabAction, useTabFeedback } from './service-tab-action';
import { bufferToField, fieldToBuffer, isValidBufferField } from './service-buffer-field';
import { ServiceFlatRequirementsCard } from './ServiceFlatRequirementsCard';
import { ServiceLegsPanel } from './ServiceLegsPanel';
import { ServiceBufferAfterMinutesField } from './ServiceBufferAfterMinutesField';
import { ServiceResourceModePicker } from './ServiceResourceModePicker';
import type {
  EditableRequirement,
  EditableLeg,
} from '@/features/booking/model/editable-service-items';
import {
  addRequirement,
  hasCombinedDemandShortfall,
  hasLabelError,
  removeRequirementAt,
  replaceRequirementAt,
  requirementErrorTarget,
  toggleRequirementType,
} from '@/features/booking/model/requirement-rows';

interface ServiceResourceRequirementsPanelProps {
  readonly serviceId: string;
  readonly initialResourceRequirements: EditableRequirement[];
  readonly initialLegs: EditableLeg[] | null;
  readonly initialBufferAfterMinutes: number | null;
  // The business's current default buffer, what a blank field inherits; null where a buffer does
  // not apply (legged and SESSION services).
  readonly tenantDefaultBufferMinutes: number | null;
  readonly onDirtyChange: (dirty: boolean) => void;
  readonly onActionChange: ServiceTabActionChange;
  // Legs set the service's duration (their span), so the Detalhes tab needs the new value.
  readonly onLegsSaved?: (totalSpanMinutes: number) => void;
  // The flat requirements as saved, for the Políticas tab's recurrence hint (TD49-S03).
  readonly onRequirementsSaved?: (requirements: ResourceRequirementItem[]) => void;
}

export function ServiceResourceRequirementsPanel({
  serviceId,
  initialResourceRequirements,
  initialLegs,
  initialBufferAfterMinutes,
  tenantDefaultBufferMinutes,
  onDirtyChange,
  onActionChange,
  onLegsSaved,
  onRequirementsSaved,
}: ServiceResourceRequirementsPanelProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');
  const locale = useResolvedLocale();
  const {
    data: resourcesData,
    isLoading: resourcesLoading,
    isError: resourcesLoadFailed,
  } = useResources({ isActive: true });
  const updateResourceRequirements = useUpdateServiceResourceRequirements();
  const updateLegs = useUpdateServiceLegs();
  const updateService = useUpdateService();

  const [mode, setMode] = useState<'flat' | 'legs'>(initialLegs ? 'legs' : 'flat');
  const [requirements, setRequirements] = useState(initialResourceRequirements);
  const [legs, setLegs] = useState<EditableLeg[]>(initialLegs ?? []);
  // '' = no override (the service inherits the business default and is saved as null); a number,
  // including '0', is an explicit override.
  const [bufferAfterMinutes, setBufferAfterMinutes] = useState(
    bufferToField(initialBufferAfterMinutes),
  );
  // What each endpoint last accepted, so a save only sends what the manager actually changed — a
  // buffer-only edit never touches the requirements endpoint (a resource-free service holds [],
  // which is exactly what it must not be re-sent), and a retry after a half-failed save resends
  // only the part that did not land.
  const [savedRequirements, setSavedRequirements] = useState(initialResourceRequirements);
  const [savedLegs, setSavedLegs] = useState<EditableLeg[] | null>(initialLegs);
  const [savedBuffer, setSavedBuffer] = useState(bufferToField(initialBufferAfterMinutes));
  const [dirty, setDirty] = useState(false);
  const form = useFormFeedback();
  const feedback = useTabFeedback(form);
  // Service.setResourceRequirements() rejects (409) whenever the aggregate's own persisted
  // `legs` is non-null — legged→flat is deliberately not a supported transition via this
  // endpoint (service.aggregate.ts's own comment). Tracked as state (not derived from the
  // initialLegs prop alone) so a flat→legs save *within this same page session* locks the flat
  // option immediately, instead of only after a reload re-supplies initialLegs (Codex finding).
  const [legsLockedOnServer, setLegsLockedOnServer] = useState(initialLegs !== null);
  const requirementsChanged = JSON.stringify(requirements) !== JSON.stringify(savedRequirements);
  // Null until a flat service is first turned into a legged one: that save must always be sent.
  const legsChanged = JSON.stringify(legs) !== JSON.stringify(savedLegs);
  const bufferChanged = bufferAfterMinutes !== savedBuffer;
  // Only a flat service has a buffer to validate; legs mode disables the field.
  const bufferInvalid = mode === 'flat' && !isValidBufferField(bufferAfterMinutes);

  function markDirty(): void {
    if (!dirty) {
      setDirty(true);
      onDirtyChange(true);
    }
    form.clear();
  }

  function handleSelectMode(nextMode: 'flat' | 'legs'): void {
    if (nextMode === mode) return;
    setMode(nextMode);
    markDirty();
  }

  // Every requirement edit replaces the list by its row index: the row keeps its id and label, and
  // the list stays in the order it is rendered and sent.
  function editRequirements(edit: (current: EditableRequirement[]) => EditableRequirement[]): void {
    setRequirements(edit);
    markDirty();
  }

  // Failing rows are named by the backend (`resourceRequirements.<i>.<prop>`); the row's label (or
  // its quantity) shows the message next to the summary in the action pane.
  function handleSaveError(err: unknown): void {
    const { message, field } = resolveApiErrorFeedback(err, locale);
    const target = field ? requirementErrorTarget(field) : null;
    if (!target) {
      form.setFromApiError(err, locale);
      return;
    }
    form.setError(message);
    form.setFieldErrors({ [target]: message });
  }

  async function handleSave(): Promise<void> {
    form.clear();
    // useResources() is async — resourcesData is undefined until it resolves. Without this
    // guard, normalizeResourcePoolIds would treat every active resource as inactive on a save
    // that races ahead of the query (or one that lands after it failed), silently dropping every
    // requirement's resourcePoolIds instead of leaving them untouched (Codex finding).
    if (resourcesLoading || resourcesLoadFailed) {
      form.setError(t('recursosResourcesLoadError'));
      return;
    }
    const availableResources = resourcesData?.items ?? [];
    try {
      if (mode === 'legs') {
        if (legsChanged) {
          const saved = await updateLegs.mutateAsync({
            id: serviceId,
            body: { legs: normalizeLegsResourcePoolIds(legs, availableResources) },
          });
          setLegsLockedOnServer(true);
          // The server's legs carry the ids of the rows this save created: the next save must name
          // them, or it would delete and recreate them. The editor is inert while the save is
          // pending, so no newer edit can exist to be overwritten.
          setLegs(saved.legs);
          setSavedLegs(saved.legs);
          onLegsSaved?.(saved.totalSpanMinutes);
        }
      } else {
        // Two independent mutations, each sent only when its own value changed: requirements
        // first, then the buffer.
        if (requirementsChanged) {
          const saved = await updateResourceRequirements.mutateAsync({
            id: serviceId,
            body: {
              resourceRequirements: requirements.map((requirement) =>
                normalizeResourcePoolIds(requirement, availableResources),
              ),
            },
          });
          // Adopt the server's rows (they carry the ids of the rows this save created) as both the
          // form state and the baseline. The editor is inert while the save is pending, so no
          // newer edit can exist to be overwritten.
          setSavedRequirements(saved.resourceRequirements);
          setRequirements(saved.resourceRequirements);
          onRequirementsSaved?.(saved.resourceRequirements);
        }
        if (bufferChanged) {
          // A blank field clears the override (null = inherit the business default); 0 is a
          // real "no buffer" override.
          await updateService.mutateAsync({
            id: serviceId,
            body: { bufferAfterMinutes: fieldToBuffer(bufferAfterMinutes) },
          });
          setSavedBuffer(bufferAfterMinutes);
        }
      }
      setDirty(false);
      onDirtyChange(false);
      form.setSuccess(t('recursosSavedBody'));
    } catch (err) {
      handleSaveError(err);
    }
  }

  const isSaving =
    updateResourceRequirements.isPending || updateLegs.isPending || updateService.isPending;
  // Mirrors ServiceLegsPanel's own inline min-2-legs hint — block the save itself, not just show
  // the hint, so a legs-mode save with 0/1 legs can't reach the backend's own 422 for this
  // (CodeRabbit finding).
  const eligibilityReady = !resourcesLoading && !resourcesLoadFailed;
  const availableByType = (type: ResourceType) =>
    (resourcesData?.items ?? []).filter((resource) => resource.type === type);
  // A requirement asking for more distinct resources than it has candidates can never be booked —
  // block the save (the backend 422s the same shape) instead of letting the manager discover it as
  // an empty calendar. Covers flat requirements and every leg's own requirements.
  const activeRequirements =
    mode === 'legs' ? legs.flatMap((leg) => leg.resourceRequirements) : requirements;
  const hasUnsatisfiableQuantity = hasUnsatisfiableRequirement(activeRequirements, availableByType);
  // A label that is missing or repeated, or rows whose pools cannot fill them together, are caught
  // here as cheap hints; the backend answers 422 for anything these let through.
  const requirementLists =
    mode === 'legs' ? legs.map((leg) => leg.resourceRequirements) : [requirements];
  const availableResources = resourcesData?.items ?? [];
  const hasRowHint = requirementLists.some(
    (list) => hasLabelError(list) || hasCombinedDemandShortfall(list, availableResources),
  );
  const canSave =
    !isSaving &&
    !resourcesLoading &&
    !resourcesLoadFailed &&
    !(mode === 'legs' && legs.length < 2) &&
    !hasUnsatisfiableQuantity &&
    !hasRowHint &&
    !bufferInvalid;

  // While a label or demand hint blocks the save, the action pane says why (the inline errors name
  // the rows). Any edit has already cleared the previous save's result, so nothing is hidden.
  const hintsMessage = t('requirementHintsSummary');
  const hintsFeedback = useMemo<FeedbackModel | null>(
    () => (hasRowHint ? { variant: 'error', title: hintsMessage } : null),
    [hasRowHint, hintsMessage],
  );

  useRegisterTabAction(onActionChange, {
    label: t('recursosSaveButton'),
    disabled: !canSave,
    pending: isSaving,
    onSubmit: handleSave,
    feedback: hintsFeedback ?? feedback,
  });

  return (
    // Inert while a save is pending: an edit made then could not be matched to the ids the save
    // mints, and the next save would delete and recreate the row.
    <div className="space-y-5" inert={isSaving}>
      <ServiceResourceModePicker
        mode={mode}
        legsLockedOnServer={legsLockedOnServer}
        onSelectMode={handleSelectMode}
      />

      {mode === 'flat' ? (
        <ServiceFlatRequirementsCard
          requirements={requirements}
          availableByType={availableByType}
          eligibilityReady={eligibilityReady}
          feedback={form}
          onToggleType={(type, checked) =>
            editRequirements((current) => toggleRequirementType(current, type, checked))
          }
          onAddRequirement={(type) => editRequirements((current) => addRequirement(current, type))}
          onRemoveRequirement={(index) =>
            editRequirements((current) => removeRequirementAt(current, index))
          }
          onChangeRequirement={(index, next) =>
            editRequirements((current) => replaceRequirementAt(current, index, next))
          }
        />
      ) : (
        <ServiceLegsPanel
          legs={legs}
          availableResourcesByType={availableByType}
          eligibilityReady={eligibilityReady}
          feedback={form}
          onChange={(next) => {
            setLegs(next);
            markDirty();
          }}
        />
      )}

      <ServiceBufferAfterMinutesField
        value={bufferAfterMinutes}
        disabled={mode === 'legs'}
        tenantDefaultMinutes={tenantDefaultBufferMinutes}
        invalid={bufferInvalid}
        onChange={(value) => {
          setBufferAfterMinutes(value);
          markDirty();
        }}
      />
    </div>
  );
}
