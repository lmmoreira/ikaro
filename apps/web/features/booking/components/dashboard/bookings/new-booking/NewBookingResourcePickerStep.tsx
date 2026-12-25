'use client';

import { Radio } from '@/shared/components/ui/radio';
import { useTranslations } from 'next-intl';
import type {
  HotsiteServiceResourceOptionsRequirement,
  HotsiteServiceResponse,
} from '@ikaro/types';
import type { PickerUnit } from '@/features/booking/model/booking-steps';
import {
  describePickerUnit,
  pickHintOf,
  resourceInitials,
} from '@/features/booking/model/resource-picker-copy';
import { findPick, holderOf } from '@/features/booking/model/resource-picks';
import { useRequirementTitle } from '@/features/booking/hooks/useRequirementTitle';
import { NewBookingStepLayout } from './NewBookingStepLayout';
import { SECTION_LABEL_CLASS } from './new-booking-styles';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import type { ResourcePick } from '@/features/booking/model/resource-picks';

type PickerStatus = 'loading' | 'error' | 'ready';

interface NewBookingResourcePickerStepProps {
  readonly unit: PickerUnit;
  readonly service: HotsiteServiceResponse;
  readonly requirements: readonly HotsiteServiceResourceOptionsRequirement[];
  readonly picks: readonly ResourcePick[];
  readonly repickIds?: ReadonlySet<string>;
  readonly status: PickerStatus;
  readonly reselectMessage: string | null;
  readonly onPick: (
    requirement: HotsiteServiceResourceOptionsRequirement,
    resourceId: string,
  ) => void;
  readonly onRetry: () => void;
  readonly summary: React.ReactNode;
  readonly onBack: () => void;
  readonly onNext: () => void;
}

function PickerSection({
  requirement,
  requirements,
  picks,
  needsPick,
  onPick,
}: {
  readonly requirement: HotsiteServiceResourceOptionsRequirement;
  readonly requirements: readonly HotsiteServiceResourceOptionsRequirement[];
  readonly picks: readonly ResourcePick[];
  readonly needsPick: boolean;
  readonly onPick: (resourceId: string) => void;
}): React.JSX.Element {
  const t = useTranslations('booking.resourcePicker');
  const title = useRequirementTitle();
  const pickedId = findPick(picks, requirement);
  const groupName = `pick-${requirement.requirementId}`;
  const messageId = `${groupName}-repick`;
  const showRepick = needsPick && pickedId === undefined;
  return (
    <fieldset
      data-testid="picker-section"
      data-resource-type={requirement.resourceType}
      data-requirement-id={requirement.requirementId}
      aria-describedby={showRepick ? messageId : undefined}
    >
      <legend className={SECTION_LABEL_CLASS}>
        {requirement.label && (
          <small className="block text-xs font-normal text-gray-500">
            {t(`sectionTitle.${requirement.resourceType}`)}
          </small>
        )}
        {title(requirement)}
      </legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {requirement.options.map((option) => {
          const checked = pickedId === option.resourceId;
          const holder = holderOf(picks, requirement, option.resourceId, requirements);
          return (
            <label
              key={option.resourceId}
              data-testid="picker-option"
              data-resource-id={option.resourceId}
              className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 focus-within:ring-2 focus-within:ring-blue-200 ${
                checked
                  ? 'border-blue-500 bg-blue-50/60'
                  : 'border-gray-200 bg-white hover:bg-surface-panel'
              }`}
            >
              <Radio
                name={groupName}
                className="sr-only"
                checked={checked}
                onChange={() => onPick(option.resourceId)}
              />
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700"
              >
                {resourceInitials(option.name)}
              </span>
              <span className="flex flex-col">
                <span className="text-sm font-semibold text-gray-900">{option.name}</span>
                {holder && (
                  <span className="text-xs text-gray-500" data-testid="picker-option-taken">
                    {t('takenIn', { label: title(holder) })}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {showRepick && <FieldFeedback id={messageId}>{t('repickSection')}</FieldFeedback>}
    </fieldset>
  );
}

// One picker step per unit — a section per CUSTOMER_CHOICE requirement of a flat service or bundle,
// a step per leg for a legged one — with the same headings, hints and gate as the hotsite's
// (describePickerUnit); nothing is ever pre-selected.
export function NewBookingResourcePickerStep({
  unit,
  service,
  requirements,
  picks,
  repickIds,
  status,
  reselectMessage,
  onPick,
  onRetry,
  summary,
  onBack,
  onNext,
}: NewBookingResourcePickerStepProps): React.JSX.Element {
  const t = useTranslations('booking.resourcePicker');
  const tn = useTranslations('dashboard.newBooking.steps');
  const description = describePickerUnit(unit, service, requirements, picks);
  const { heading, leg } = description;
  let title = t('headingMulti');
  if (heading.kind === 'leg') title = heading.name;
  else if (heading.kind === 'single') title = t(`headingSingle.${heading.resourceType}`);
  const hint = pickHintOf(description.requirements);

  return (
    <NewBookingStepLayout
      summary={summary}
      onBack={onBack}
      onNext={onNext}
      nextDisabled={!description.allPicked || status !== 'ready'}
    >
      <div data-testid="step-resource-picker" data-unit={unit.key}>
        <h2 className="text-xl font-bold text-gray-900" data-testid="picker-heading">
          {title}
        </h2>
        {leg && (
          <p className="mt-1 text-sm text-gray-600">
            {service.name} · {t('legSubtitle', { index: leg.index, total: leg.total })}
          </p>
        )}
      </div>

      {reselectMessage && (
        <FeedbackMessage
          focusOnMount
          testId="picker-reselect-error"
          title={reselectMessage}
          hint={t('reselectHint')}
        />
      )}
      {status === 'loading' && (
        <output className="block text-sm text-gray-600" aria-busy="true">
          {t('loading')}
        </output>
      )}
      {status === 'error' && (
        <FeedbackMessage
          testId="picker-load-error"
          title={t('loadError')}
          hint={t('loadErrorHint')}
          onRetry={onRetry}
          retryLabel={tn('retry')}
        />
      )}
      {status === 'ready' && (
        <>
          {description.requirements.map((requirement) => (
            <PickerSection
              key={requirement.requirementId}
              requirement={requirement}
              requirements={description.requirements}
              picks={picks}
              needsPick={repickIds?.has(requirement.requirementId) ?? false}
              onPick={(resourceId) => onPick(requirement, resourceId)}
            />
          ))}
          {!description.allPicked && (
            <p className="text-sm text-gray-600" data-testid="picker-hint">
              {hint.scope === 'single'
                ? t(`pickHintSingle.${hint.resourceType}`)
                : t('pickHintMulti')}
            </p>
          )}
        </>
      )}
    </NewBookingStepLayout>
  );
}
