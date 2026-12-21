'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import type { ResourceResponse, ResourceType } from '@ikaro/types';
import { Button } from '@/shared/components/ui/button';
import { Checkbox } from '@/shared/components/ui/checkbox';
import { Label } from '@/shared/components/ui/label';
import type { EditableRequirement } from '@/features/booking/model/editable-service-items';
import {
  MAX_REQUIREMENTS_PER_TYPE,
  MAX_REQUIREMENT_UNITS,
  canAddRequirement,
  combinedDemandShortfall,
  labelErrorAt,
  poolOverlapOf,
  rowsOfType,
} from '@/features/booking/model/requirement-rows';
import { ServiceRequirementBlock, type RequirementFeedback } from './ServiceRequirementBlock';

// Shared by ServiceFlatRequirementsCard (flat/bundle mode) and ServiceLegsPanel (per leg): one
// resource type's card. The checkbox says whether the type is needed at all; the type then holds
// one requirement (drawn exactly as the form always drew it) or several, each in its own block
// with a label (TD72 Story 5). Selection modes are offered uniformly for every type (decided at
// /story-discovery, 2026-09-18).

const TYPE_LABEL_KEYS: Record<ResourceType, string> = {
  LOCATION: 'resourceTypeLocation',
  STAFF: 'resourceTypeStaff',
  ROOM: 'resourceTypeRoom',
  EQUIPMENT: 'resourceTypeEquipment',
};

const ADD_BUTTON_KEYS: Partial<Record<ResourceType, string>> = {
  STAFF: 'requirementAddStaff',
  ROOM: 'requirementAddRoom',
  EQUIPMENT: 'requirementAddEquipment',
};

interface ServiceResourceTypeFieldsProps {
  readonly type: ResourceType;
  // The whole requirement list of this scope: a row's index in it is what the backend's `field`
  // path counts, and the label and demand hints compare a row with its siblings.
  readonly requirements: readonly EditableRequirement[];
  readonly availableResources: readonly ResourceResponse[];
  // Disambiguates repeated instances of this component (the flat checklist vs. each leg) for
  // the `id`/`htmlFor` pairing and the data-scope query attribute: data-testid itself must stay a
  // static string (E2E-3, docs/TESTING_STRATEGY.md § Never encode data into data-testid).
  readonly scope: string;
  // The leg's own `legIndex`, null for a flat service.
  readonly legIndex: number | null;
  // False while the active-resource list is still loading (or failed): the eligibility checks
  // compare against `availableResources`, which is empty until then, and would flash a false
  // "quantity exceeds"/"stale pool" error.
  readonly eligibilityReady?: boolean;
  readonly feedback: RequirementFeedback;
  readonly onToggle: (checked: boolean) => void;
  readonly onAdd: () => void;
  readonly onRemove: (index: number) => void;
  readonly onChange: (index: number, next: EditableRequirement) => void;
}

type FocusRequest = 'new-label' | 'add-button';

// After an add the new row's label takes focus; after a remove the add button does, so the
// keyboard never lands on a control that just left the page. The request waits in a ref until the
// row count changes (the new row is then on the page); a remove also focuses the add button at
// once, which is enough unless the cap had disabled it.
function useRowFocus(rowCount: number) {
  const pending = useRef<FocusRequest | null>(null);
  const labelRef = useRef<HTMLInputElement | null>(null);
  const addRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (pending.current === 'new-label') labelRef.current?.focus();
    if (pending.current === 'add-button') addRef.current?.focus();
    pending.current = null;
  }, [rowCount]);

  function request(next: FocusRequest): void {
    pending.current = next;
    if (next === 'add-button') addRef.current?.focus();
  }

  return { labelRef, addRef, request };
}

export function ServiceResourceTypeFields({
  type,
  requirements,
  availableResources,
  scope,
  legIndex,
  eligibilityReady = true,
  feedback,
  onToggle,
  onAdd,
  onRemove,
  onChange,
}: ServiceResourceTypeFieldsProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');
  const rows = rowsOfType(requirements, type);
  const checked = rows.length > 0;
  const repeated = rows.length >= 2;
  const canAdd = canAddRequirement(requirements, type);
  const checkboxId = `${scope}-${type}-checkbox`;
  const { labelRef, addRef, request } = useRowFocus(rows.length);
  const shortfall = eligibilityReady
    ? combinedDemandShortfall(requirements, type, availableResources)
    : null;
  const typeLabel = t(TYPE_LABEL_KEYS[type]);
  const addKey = ADD_BUTTON_KEYS[type];

  return (
    <div
      className="rounded-2xl border border-slate-200 p-4"
      data-testid="resource-type-fields"
      data-scope={scope}
      data-resource-type={type}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          id={checkboxId}
          data-testid="resource-type-checkbox"
          data-scope={scope}
          data-resource-type={type}
          checked={checked}
          disabled={repeated}
          aria-describedby={repeated ? `${checkboxId}-locked` : undefined}
          onChange={(event) => onToggle(event.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-gray-300"
        />
        <div className="flex-1">
          <Label htmlFor={checkboxId} className="mb-0 cursor-pointer">
            <div className="text-sm font-semibold text-gray-900">{typeLabel}</div>
          </Label>
          {repeated && (
            <p id={`${checkboxId}-locked`} className="mt-0.5 text-xs text-gray-500">
              {t('requirementTypeLockedHint')}
            </p>
          )}
        </div>
      </div>

      {checked && (
        <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
          {rows.map((row, position) => (
            <ServiceRequirementBlock
              key={row.index}
              type={type}
              typeLabel={typeLabel}
              row={row}
              repeated={repeated}
              availableResources={availableResources}
              scope={scope}
              legIndex={legIndex}
              eligibilityReady={eligibilityReady}
              feedback={feedback}
              labelError={labelErrorAt(requirements, row.index)}
              overlap={poolOverlapOf(requirements, row.index, availableResources)}
              demandShortfall={position === rows.length - 1 ? shortfall : null}
              labelInputRef={position === rows.length - 1 ? labelRef : undefined}
              onChange={onChange}
              onRemove={(index) => {
                request('add-button');
                onRemove(index);
              }}
            />
          ))}

          {addKey && (
            <div>
              <Button
                ref={addRef}
                type="button"
                variant="outline"
                size="sm"
                data-testid="requirement-add"
                disabled={!canAdd}
                aria-describedby={`${checkboxId}-count-hint`}
                onClick={() => {
                  request('new-label');
                  onAdd();
                }}
              >
                {t(addKey)}
              </Button>
              <p
                id={`${checkboxId}-count-hint`}
                data-testid="requirement-count-hint"
                className="mt-1 text-xs text-gray-500"
              >
                {canAdd
                  ? t('requirementCountHint', {
                      maxPerType: MAX_REQUIREMENTS_PER_TYPE,
                      maxUnits: MAX_REQUIREMENT_UNITS,
                    })
                  : t('requirementLimitReached', { max: MAX_REQUIREMENTS_PER_TYPE })}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
