'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import type { ResourceResponse, ResourceType } from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { FIELD_INVALID_CLASS, FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { NumberInput } from '@/shared/components/ui/number-input';
import { Radio } from '@/shared/components/ui/radio';
import type { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import { cn } from '@/shared/utils/cn';
import type { EditableRequirement } from '@/features/booking/model/editable-service-items';
import {
  type CombinedDemandShortfall,
  type PoolOverlap,
  type RequirementLabelError,
  type RequirementRow,
  requirementFieldPath,
} from '@/features/booking/model/requirement-rows';
import { countQuantityCandidates, hasStaleEligiblePool } from './resource-requirement-quantity';
import { EligiblePoolPicker } from './EligiblePoolPicker';

// One requirement of a resource type: its quantity, eligible pool and "who picks" radio, plus a
// label and a Remove button once the type holds several. A lone requirement is drawn with no
// label and no block chrome, exactly as the form always drew it (TD72 Story 5, prototypes
// 03k-03o). AUTO_ANY vs. AUTO_FUNGIBLE_POOL is never asked directly: it is derived from the
// quantity (docs/BUSINESS_LOGIC_REFERENCE.md), so the 3 radios are NONE / CUSTOMER_CHOICE / AUTO.

export type RequirementFeedback = Pick<
  ReturnType<typeof useFormFeedback>,
  'fieldProps' | 'fieldErrors' | 'fieldErrorId'
>;

const LABEL_MAX_LENGTH = 80;

const LABEL_ERROR_KEYS: Record<RequirementLabelError, string> = {
  required: 'requirementLabelRequired',
  duplicate: 'requirementLabelDuplicate',
};

type SelectionModeChoice = 'NONE' | 'CUSTOMER_CHOICE' | 'AUTO';

function deriveAutoSelectionMode(requiredQuantity: number): EditableRequirement['selectionMode'] {
  return requiredQuantity > 1 ? 'AUTO_FUNGIBLE_POOL' : 'AUTO_ANY';
}

function toSelectionModeChoice(
  selectionMode: EditableRequirement['selectionMode'],
): SelectionModeChoice {
  if (selectionMode === 'NONE') return 'NONE';
  if (selectionMode === 'CUSTOMER_CHOICE') return 'CUSTOMER_CHOICE';
  return 'AUTO';
}

interface SelectionModeRadiosProps {
  readonly name: string;
  readonly choice: SelectionModeChoice;
  readonly onSelect: (choice: SelectionModeChoice) => void;
}

function SelectionModeRadios({
  name,
  choice,
  onSelect,
}: SelectionModeRadiosProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');

  return (
    <div>
      <Label className="mb-1 text-xs uppercase tracking-wide text-gray-500">
        {t('resourceSelectionModeLabel')}
      </Label>
      <div className="space-y-1.5 text-sm">
        <label className="flex items-center gap-2">
          <Radio
            name={name}
            data-testid="resource-selection-mode-none"
            checked={choice === 'NONE'}
            onChange={() => onSelect('NONE')}
          />
          {t('resourceSelectionModeNone')}
        </label>
        <label className="flex items-center gap-2">
          <Radio
            name={name}
            data-testid="resource-selection-mode-customer-choice"
            checked={choice === 'CUSTOMER_CHOICE'}
            onChange={() => onSelect('CUSTOMER_CHOICE')}
          />
          {t('resourceSelectionModeCustomerChoice')}
        </label>
        <label className="flex items-center gap-2">
          <Radio
            name={name}
            data-testid="resource-selection-mode-auto"
            checked={choice === 'AUTO'}
            onChange={() => onSelect('AUTO')}
          />
          {t('resourceSelectionModeAuto')}
        </label>
      </div>
    </div>
  );
}

interface ServiceRequirementBlockProps {
  readonly type: ResourceType;
  readonly typeLabel: string;
  readonly row: RequirementRow;
  // True once the type holds two or more requirements: shows the label and the block chrome.
  readonly repeated: boolean;
  readonly availableResources: readonly ResourceResponse[];
  // 'flat' or 'leg-<legIndex>': keeps DOM ids unique across the flat checklist and every leg.
  readonly scope: string;
  // The leg's own `legIndex`, null for a flat service: the prefix of the backend's `field` path.
  readonly legIndex: number | null;
  readonly eligibilityReady: boolean;
  readonly feedback: RequirementFeedback;
  readonly labelError: RequirementLabelError | null;
  readonly overlap: PoolOverlap | null;
  // Set on the last row of a type whose rows together ask for more than their pools hold.
  readonly demandShortfall: CombinedDemandShortfall | null;
  readonly labelInputRef?: React.Ref<HTMLInputElement>;
  readonly onChange: (index: number, next: EditableRequirement) => void;
  readonly onRemove: (index: number) => void;
}

function mergeRefs<T>(...refs: (React.Ref<T> | undefined)[]): React.RefCallback<T> {
  return (node) => {
    refs.forEach((ref) => {
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.MutableRefObject<T | null>).current = node;
    });
  };
}

export function ServiceRequirementBlock({
  type,
  typeLabel,
  row,
  repeated,
  availableResources,
  scope,
  legIndex,
  eligibilityReady,
  feedback,
  labelError,
  overlap,
  demandShortfall,
  labelInputRef,
  onChange,
  onRemove,
}: ServiceRequirementBlockProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');
  const tUnits = useTranslations('common.units');
  const { requirement, index, ordinal } = row;
  const idBase = `${scope}-${type}-${index}`;
  const labelPath = requirementFieldPath(legIndex, index, 'label');
  const quantityPath = requirementFieldPath(legIndex, index, 'requiredQuantity');
  const poolIds = requirement.resourcePoolIds;
  const eligible = poolIds
    ? availableResources.filter((resource) => poolIds.includes(resource.id))
    : [];
  // Re-derived from `eligible` (never the raw `poolIds`) so a resource that went inactive since
  // the save is dropped on the next edit. A pool with no active id (all stale, or resources still
  // loading) stays as saved: an empty pool would mean "any resource" to the backend.
  const activeEligibleIds = eligible.length > 0 ? eligible.map((resource) => resource.id) : poolIds;
  const addableResources = availableResources.filter(
    (resource) => !eligible.some((item) => item.id === resource.id),
  );
  const candidateCount = countQuantityCandidates(requirement, availableResources);
  const stalePool = eligibilityReady && hasStaleEligiblePool(requirement, availableResources);
  // A stale pool has its own notice: no second, misleading "0 eligible" quantity error.
  const quantityExceeds =
    eligibilityReady && !stalePool && requirement.requiredQuantity > candidateCount;
  const heading = t('requirementHeading', { type: typeLabel, number: ordinal });
  const label = (requirement.label ?? '').trim();
  const labelText = labelError ? t(LABEL_ERROR_KEYS[labelError]) : feedback.fieldErrors[labelPath];
  const quantityText =
    feedback.fieldErrors[quantityPath] ??
    (quantityExceeds
      ? t('resourceQuantityExceedsCandidates', {
          quantity: requirement.requiredQuantity,
          count: candidateCount,
        })
      : undefined);
  const demandText =
    demandShortfall && !quantityExceeds && !stalePool
      ? t('requirementDemandError', demandShortfall)
      : undefined;

  function update(patch: Partial<EditableRequirement>): void {
    // Spread the row itself: its id and label travel with every edit.
    onChange(index, { ...requirement, resourcePoolIds: activeEligibleIds, ...patch });
  }

  function selectMode(choice: SelectionModeChoice): void {
    update({
      selectionMode:
        choice === 'AUTO' ? deriveAutoSelectionMode(requirement.requiredQuantity) : choice,
    });
  }

  function changeQuantity(raw: string): void {
    const next = Math.max(1, Number(raw) || 1);
    const auto = toSelectionModeChoice(requirement.selectionMode) === 'AUTO';
    update(
      auto
        ? { requiredQuantity: next, selectionMode: deriveAutoSelectionMode(next) }
        : { requiredQuantity: next },
    );
  }

  const body = (
    <div className="space-y-3">
      {repeated && (
        <div>
          <Label
            htmlFor={`${idBase}-label`}
            className="mb-1 text-xs uppercase tracking-wide text-gray-500"
          >
            {t('requirementLabelField')}
          </Label>
          <Input
            id={`${idBase}-label`}
            data-testid="requirement-label"
            value={requirement.label ?? ''}
            maxLength={LABEL_MAX_LENGTH}
            onChange={(event) => update({ label: event.target.value })}
            {...feedback.fieldProps(labelPath)}
            ref={mergeRefs(feedback.fieldProps(labelPath).ref, labelInputRef)}
            aria-invalid={labelText ? true : undefined}
            aria-describedby={labelText ? feedback.fieldErrorId(labelPath) : `${idBase}-label-hint`}
            className={cn(labelText && FIELD_INVALID_CLASS)}
          />
          {labelText ? (
            <FieldFeedback id={feedback.fieldErrorId(labelPath)} testId="requirement-label-error">
              {labelText}
            </FieldFeedback>
          ) : (
            <p id={`${idBase}-label-hint`} className="mt-1 text-xs text-gray-500">
              {t('requirementLabelHint')}
            </p>
          )}
        </div>
      )}

      <div>
        <Label
          htmlFor={`${idBase}-quantity`}
          className="mb-1 text-xs uppercase tracking-wide text-gray-500"
        >
          {t('resourceQuantityLabel')}
        </Label>
        <NumberInput
          id={`${idBase}-quantity`}
          unit={tUnits('quantity')}
          min={1}
          data-testid="resource-type-quantity"
          value={requirement.requiredQuantity}
          onChange={(event) => changeQuantity(event.target.value)}
          {...feedback.fieldProps(quantityPath)}
          aria-invalid={quantityText || demandText ? true : undefined}
          aria-describedby={
            [quantityText && `${idBase}-quantity-error`, demandText && `${idBase}-demand-error`]
              .filter(Boolean)
              .join(' ') || undefined
          }
          wrapperClassName="w-28"
          className={cn('py-1.5', quantityText && FIELD_INVALID_CLASS)}
        />
        <FieldFeedback id={`${idBase}-quantity-error`} testId="resource-type-quantity-error">
          {quantityText}
        </FieldFeedback>
      </div>

      <EligiblePoolPicker
        addEligibleId={`${idBase}-add-eligible`}
        eligible={eligible}
        addableResources={addableResources}
        stalePool={stalePool}
        onChange={(resourcePoolIds) => update({ resourcePoolIds })}
        poolIds={poolIds}
      />
      {overlap && (
        <p data-testid="requirement-overlap-note" className="text-xs text-amber-700">
          {t('requirementOverlapNote', {
            resource: overlap.resourceName,
            other: t('requirementHeading', { type: typeLabel, number: overlap.otherOrdinal }),
          })}
        </p>
      )}

      <SelectionModeRadios
        name={`selmode-${idBase}`}
        choice={toSelectionModeChoice(requirement.selectionMode)}
        onSelect={selectMode}
      />
      {demandText && (
        <FieldFeedback id={`${idBase}-demand-error`} testId="requirement-demand-error">
          {demandText}
        </FieldFeedback>
      )}
    </div>
  );

  if (!repeated) return body;

  return (
    <fieldset
      data-testid="requirement-block"
      data-requirement-index={index}
      className="rounded-2xl border border-slate-200 p-3"
    >
      <legend className="px-1 text-sm font-semibold text-gray-900">
        {label ? `${heading} · ${label}` : heading}
      </legend>
      <div className="mb-2 flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="requirement-remove"
          aria-label={t('requirementRemove', { name: label ? `${heading} · ${label}` : heading })}
          onClick={() => onRemove(index)}
        >
          {t('requirementRemoveButton')}
        </Button>
      </div>
      {body}
    </fieldset>
  );
}
