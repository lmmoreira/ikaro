'use client';

import { Checkbox } from '@/shared/components/ui/checkbox';
import { NumberInput } from '@/shared/components/ui/number-input';
import { Label } from '@/shared/components/ui/label';
import { Radio } from '@/shared/components/ui/radio';
import { useTranslations } from 'next-intl';
import type { ResourceResponse, ResourceType } from '@ikaro/types';
import { FIELD_INVALID_CLASS, FieldFeedback } from '@/shared/components/ui/field-feedback';
import { cn } from '@/shared/utils/cn';
import { countQuantityCandidates, hasStaleEligiblePool } from './resource-requirement-quantity';
import { EligiblePoolPicker } from './EligiblePoolPicker';
import type { EditableRequirement } from '@/features/booking/model/editable-service-items';

// Shared by ServiceResourceRequirementsPanel (flat/bundle mode) and ServiceLegsPanel (per leg,
// scoped by leg index) — one resource-type row: checkbox → quantity → eligible-pool chips → a
// 3-way "who picks" radio (NONE/CUSTOMER_CHOICE/AUTO). Uniform across every ResourceType
// (decided at /story-discovery, 2026-09-18 — neither docs/DOMAIN_MODEL.md nor UC-050 scope
// selectionMode by resource type, unlike the prototype's Profissional-only CUSTOMER_CHOICE
// mockup).
//
// AUTO_ANY vs. AUTO_FUNGIBLE_POOL is never asked directly — docs/BUSINESS_LOGIC_REFERENCE.md
// confirms it's a UX signal tied to requiredQuantity, not independent resolution logic, so it's
// derived on save: requiredQuantity === 1 → AUTO_ANY, > 1 → AUTO_FUNGIBLE_POOL.

const TYPE_LABEL_KEYS: Record<ResourceType, string> = {
  LOCATION: 'resourceTypeLocation',
  STAFF: 'resourceTypeStaff',
  ROOM: 'resourceTypeRoom',
  EQUIPMENT: 'resourceTypeEquipment',
};

interface ServiceResourceTypeFieldsProps {
  readonly type: ResourceType;
  readonly checked: boolean;
  readonly requirement: EditableRequirement | null;
  readonly availableResources: readonly ResourceResponse[];
  readonly radioGroupName: string;
  // Disambiguates repeated instances of this component (the flat checklist vs. each leg) for
  // both the `id`/`htmlFor` pairing below and the data-scope query attribute — data-testid itself
  // must stay a static string (E2E-3, docs/TESTING_STRATEGY.md § Never encode data into
  // data-testid).
  readonly scope: string;
  // False while the active-resource list is still loading (or failed): the eligibility checks
  // below compare against `availableResources`, which is empty until then and would flash a
  // false "quantity exceeds"/"stale pool" error.
  readonly eligibilityReady?: boolean;
  readonly onToggle: (checked: boolean) => void;
  readonly onChange: (next: EditableRequirement) => void;
}

function deriveAutoSelectionMode(requiredQuantity: number): EditableRequirement['selectionMode'] {
  return requiredQuantity > 1 ? 'AUTO_FUNGIBLE_POOL' : 'AUTO_ANY';
}

// The 3 real choices a manager picks from — AUTO_ANY/AUTO_FUNGIBLE_POOL collapse into one radio
// (derived from requiredQuantity, docs/BUSINESS_LOGIC_REFERENCE.md), but NONE is its own
// distinct, selectable choice (UC-050 step 2, story-discovery 2026-09-18: "all 4 selectionMode
// options... are offered uniformly for every resource type") — not a fallback/default value.
type SelectionModeChoice = 'NONE' | 'CUSTOMER_CHOICE' | 'AUTO';

function toSelectionModeChoice(
  selectionMode: EditableRequirement['selectionMode'] | undefined,
): SelectionModeChoice {
  if (selectionMode === 'NONE') return 'NONE';
  if (selectionMode === 'CUSTOMER_CHOICE') return 'CUSTOMER_CHOICE';
  return 'AUTO';
}

export function ServiceResourceTypeFields({
  type,
  checked,
  requirement,
  availableResources,
  radioGroupName,
  scope,
  eligibilityReady = true,
  onToggle,
  onChange,
}: ServiceResourceTypeFieldsProps): React.JSX.Element {
  const t = useTranslations('dashboard.servicesPage');
  const tUnits = useTranslations('common.units');
  const checkboxId = `${scope}-${type}-checkbox`;
  const quantityId = `${scope}-${type}-quantity`;
  const addEligibleId = `${scope}-${type}-add-eligible`;
  const requiredQuantity = requirement?.requiredQuantity ?? 1;
  const poolIds = requirement?.resourcePoolIds ?? null;
  const eligible = poolIds
    ? availableResources.filter((resource) => poolIds.includes(resource.id))
    : [];
  // Re-derived from `eligible` (never the raw `poolIds`) so a resource that went inactive since
  // this requirement was last saved is silently dropped on the very next edit, instead of
  // resurfacing as an opaque "pool-id-not-active" 422 on save (CodeRabbit round-1 finding).
  const activeEligibleIds = poolIds ? eligible.map((resource) => resource.id) : null;
  const addableResources = availableResources.filter(
    (resource) => !eligible.some((item) => item.id === resource.id),
  );
  const selectionModeChoice = toSelectionModeChoice(requirement?.selectionMode);
  const candidateCount = requirement
    ? countQuantityCandidates(requirement, availableResources)
    : availableResources.length;
  const stalePool =
    eligibilityReady &&
    requirement !== null &&
    hasStaleEligiblePool(requirement, availableResources);
  // A stale pool has its own notice — don't stack a second, misleading "0 eligible" quantity error.
  const quantityExceedsCandidates =
    eligibilityReady && !stalePool && requiredQuantity > candidateCount;

  function updateRequirement(patch: Partial<EditableRequirement>): void {
    onChange({
      type,
      selectionMode: requirement?.selectionMode ?? 'AUTO_ANY',
      resourcePoolIds: activeEligibleIds,
      requiredQuantity,
      ...patch,
    });
  }

  function selectMode(choice: SelectionModeChoice): void {
    const selectionMode = choice === 'AUTO' ? deriveAutoSelectionMode(requiredQuantity) : choice;
    updateRequirement({ selectionMode });
  }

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
          onChange={(event) => onToggle(event.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-gray-300"
        />
        <Label htmlFor={checkboxId} className="mb-0 flex-1 cursor-pointer">
          <div className="text-sm font-semibold text-gray-900">{t(TYPE_LABEL_KEYS[type])}</div>
        </Label>
      </div>

      {checked && (
        <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
          <div>
            <Label
              htmlFor={quantityId}
              className="mb-1 text-xs uppercase tracking-wide text-gray-500"
            >
              {t('resourceQuantityLabel')}
            </Label>
            <NumberInput
              id={quantityId}
              unit={tUnits('quantity')}
              min={1}
              data-testid="resource-type-quantity"
              value={requiredQuantity}
              onChange={(event) => {
                const nextQuantity = Math.max(1, Number(event.target.value) || 1);
                updateRequirement(
                  selectionModeChoice === 'AUTO'
                    ? {
                        requiredQuantity: nextQuantity,
                        selectionMode: deriveAutoSelectionMode(nextQuantity),
                      }
                    : { requiredQuantity: nextQuantity },
                );
              }}
              aria-invalid={quantityExceedsCandidates}
              aria-describedby={quantityExceedsCandidates ? `${quantityId}-error` : undefined}
              wrapperClassName="w-28"
              className={cn('py-1.5', quantityExceedsCandidates && FIELD_INVALID_CLASS)}
            />
            {quantityExceedsCandidates && (
              <FieldFeedback id={`${quantityId}-error`} testId="resource-type-quantity-error">
                {t('resourceQuantityExceedsCandidates', {
                  quantity: requiredQuantity,
                  count: candidateCount,
                })}
              </FieldFeedback>
            )}
          </div>

          <EligiblePoolPicker
            addEligibleId={addEligibleId}
            eligible={eligible}
            addableResources={addableResources}
            stalePool={stalePool}
            onChange={(resourcePoolIds) => updateRequirement({ resourcePoolIds })}
            poolIds={poolIds}
          />

          <div>
            <Label className="mb-1 text-xs uppercase tracking-wide text-gray-500">
              {t('resourceSelectionModeLabel')}
            </Label>
            <div className="space-y-1.5 text-sm">
              <label className="flex items-center gap-2">
                <Radio
                  name={radioGroupName}
                  data-testid="resource-selection-mode-none"
                  checked={selectionModeChoice === 'NONE'}
                  onChange={() => selectMode('NONE')}
                />
                {t('resourceSelectionModeNone')}
              </label>
              <label className="flex items-center gap-2">
                <Radio
                  name={radioGroupName}
                  data-testid="resource-selection-mode-customer-choice"
                  checked={selectionModeChoice === 'CUSTOMER_CHOICE'}
                  onChange={() => selectMode('CUSTOMER_CHOICE')}
                />
                {t('resourceSelectionModeCustomerChoice')}
              </label>
              <label className="flex items-center gap-2">
                <Radio
                  name={radioGroupName}
                  data-testid="resource-selection-mode-auto"
                  checked={selectionModeChoice === 'AUTO'}
                  onChange={() => selectMode('AUTO')}
                />
                {t('resourceSelectionModeAuto')}
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
