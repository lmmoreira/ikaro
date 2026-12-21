'use client';

import type React from 'react';
import { useTranslations } from 'next-intl';
import type { HotsiteServiceResourceOptionsRequirement } from '@ikaro/types';
import { BrandedFeedbackMessage } from '@/shared/components/hotsite/branded-feedback-message';
import { BrandedFieldFeedback } from '@/shared/components/hotsite/branded-field-feedback';
import { useRequirementTitle } from '@/features/booking/hooks/useRequirementTitle';
import { pickHintOf, resourceInitials } from '@/features/booking/model/resource-picker-copy';
import { findPick, holderOf } from '@/features/booking/model/resource-picks';
import type { ResourcePick } from '@/features/booking/model/resource-picks';

export type ResourcePickerStatus = 'loading' | 'error' | 'ready';

interface ResourcePickerProps {
  readonly heading: string;
  readonly subtitle?: string;
  readonly summaryLine?: string;
  readonly status: ResourcePickerStatus;
  readonly requirements: readonly HotsiteServiceResourceOptionsRequirement[];
  readonly picks: readonly ResourcePick[];
  /** Requirement ids whose section must be picked again (a refused or taken pick). */
  readonly repickIds?: ReadonlySet<string>;
  readonly onPick: (
    requirement: HotsiteServiceResourceOptionsRequirement,
    resourceId: string,
  ) => void;
  readonly onRetry: () => void;
}

interface SectionProps {
  readonly requirement: HotsiteServiceResourceOptionsRequirement;
  readonly requirements: readonly HotsiteServiceResourceOptionsRequirement[];
  readonly picks: readonly ResourcePick[];
  readonly needsPick: boolean;
  readonly onPick: (resourceId: string) => void;
}

// One section per requirement: the tenant's label as the title with the type as a small caption,
// or the type alone when the requirement has no label. A resource a sibling section of the unit
// already holds stays selectable and names its holder; choosing it moves it.
function PickerSection({
  requirement,
  requirements,
  picks,
  needsPick,
  onPick,
}: SectionProps): React.JSX.Element {
  const t = useTranslations('booking.resourcePicker');
  const title = useRequirementTitle();
  const pickedId = findPick(picks, requirement);
  const groupName = `pick-${requirement.requirementId}`;
  const messageId = `${groupName}-repick`;
  const showRepick = needsPick && pickedId === undefined;
  return (
    <fieldset
      className="mt-5 border-0 p-0"
      data-testid="picker-section"
      data-resource-type={requirement.resourceType}
      data-requirement-id={requirement.requirementId}
      aria-describedby={showRepick ? messageId : undefined}
    >
      <legend className="mb-2 text-sm font-bold" style={{ color: 'var(--ba-text)' }}>
        {requirement.label && (
          <small className="mb-0.5 block text-xs font-normal opacity-70">
            {t(`sectionTitle.${requirement.resourceType}`)}
          </small>
        )}
        {title(requirement)}
      </legend>
      <div className="flex flex-col gap-3">
        {requirement.options.map((option) => {
          const checked = pickedId === option.resourceId;
          const holder = holderOf(picks, requirement, option.resourceId, requirements);
          return (
            <label
              key={option.resourceId}
              className="flex cursor-pointer items-center gap-3.5 border-2 p-3.5 focus-within:ring-2"
              style={{
                borderRadius: 'var(--ba-radius)',
                borderColor: checked ? 'var(--ba-primary)' : 'var(--ba-secondary)',
              }}
              data-testid="picker-option"
              data-resource-id={option.resourceId}
            >
              <input
                type="radio"
                name={groupName}
                className="sr-only"
                checked={checked}
                onChange={() => onPick(option.resourceId)}
              />
              <span
                aria-hidden="true"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-bold text-white"
                style={{ backgroundColor: 'var(--ba-primary)' }}
              >
                {resourceInitials(option.name)}
              </span>
              <span className="flex flex-col">
                <span className="font-semibold" style={{ color: 'var(--ba-text)' }}>
                  {option.name}
                </span>
                {holder && (
                  <span
                    className="text-xs opacity-70"
                    style={{ color: 'var(--ba-text)' }}
                    data-testid="picker-option-taken"
                  >
                    {t('takenIn', { label: title(holder) })}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {showRepick && (
        <BrandedFieldFeedback id={messageId}>{t('repickSection')}</BrandedFieldFeedback>
      )}
    </fieldset>
  );
}

function pickHint(
  t: ReturnType<typeof useTranslations>,
  requirements: readonly HotsiteServiceResourceOptionsRequirement[],
): string {
  const hint = pickHintOf(requirements);
  return hint.scope === 'single' ? t(`pickHintSingle.${hint.resourceType}`) : t('pickHintMulti');
}

// One generic picker for every resource type and service type: a section (radio group) per
// CUSTOMER_CHOICE requirement of the unit. Nothing is ever pre-selected. Automatic resources never
// reach it — the unit's requirements are CUSTOMER_CHOICE only.
export function ResourcePicker({
  heading,
  subtitle,
  summaryLine,
  status,
  requirements,
  picks,
  repickIds,
  onPick,
  onRetry,
}: ResourcePickerProps): React.JSX.Element {
  const t = useTranslations('booking.resourcePicker');
  const tb = useTranslations('booking');
  const allPicked = requirements.every((req) => findPick(picks, req) !== undefined);

  return (
    <div data-testid="resource-picker">
      <h2
        className="text-2xl font-bold"
        style={{ color: 'var(--ba-text)' }}
        data-testid="picker-heading"
      >
        {heading}
      </h2>
      {subtitle && (
        <p className="mt-1 text-sm opacity-70" data-testid="picker-subtitle">
          {subtitle}
        </p>
      )}
      {summaryLine && <p className="mt-1 text-sm opacity-75">{summaryLine}</p>}

      {status === 'loading' && (
        <output className="mt-4 block" aria-busy="true" data-testid="picker-loading">
          {t('loading')}
        </output>
      )}

      {status === 'error' && (
        <div className="mt-4" data-testid="picker-load-error">
          <BrandedFeedbackMessage
            title={t('loadError')}
            hint={t('loadErrorHint')}
            onRetry={onRetry}
            retryLabel={tb('errors.tryAgain')}
          />
        </div>
      )}

      {status === 'ready' && (
        <>
          {requirements.map((requirement) => (
            <PickerSection
              key={requirement.requirementId}
              requirement={requirement}
              requirements={requirements}
              picks={picks}
              needsPick={repickIds?.has(requirement.requirementId) ?? false}
              onPick={(resourceId) => onPick(requirement, resourceId)}
            />
          ))}
          {!allPicked && (
            <p className="mt-4 text-sm opacity-70" data-testid="picker-hint">
              {pickHint(t, requirements)}
            </p>
          )}
        </>
      )}
    </div>
  );
}
