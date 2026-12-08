'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { HotsiteServiceResponse, RecurringBookingScheduleListItem } from '@ikaro/types';
import {
  buildCreateRequest,
  checkFirstOccurrence,
  earliestStartDate,
  refusalForFirstOccurrence,
  validateDraft,
  type CreateOutcome,
  type RecurringScheduleDraft,
} from '@/features/booking/model/recurring-schedule-form';
import { choiceRequirements } from '@/features/booking/model/recurring-requirements';
import type { NoRecurrenceServicesReason } from '@/features/booking/model/recurring-service-eligibility';
import { useFormatting } from '@/shared/lib/formatting/use-formatting';
import { useCreateRecurringSchedule } from '../../hooks/useCreateRecurringSchedule';
import { useRecurringResourceOptions } from '@/features/booking/hooks/useRecurringResourceOptions';
import { recurringScheduleListPath } from '../../recurring-schedule-model';
import { useCustomerTopbarStatus } from '../customer-topbar-status-context';
import { useCustomerLeaveGuard } from '../use-customer-leave-guard';
import { UnsavedChangesDialog } from '@/shared/components/UnsavedChangesDialog';
import { useRecurringPatternDirty } from '@/features/booking/hooks/useRecurringPatternDirty';
import { NewRecurringScheduleForm } from './NewRecurringScheduleForm';
import { NewRecurringScheduleRenewalNotice } from './NewRecurringScheduleRenewalNotice';
import { NewRecurringScheduleResult } from './NewRecurringScheduleResult';
import { NewRecurringScheduleReview } from './NewRecurringScheduleReview';
import { buildResourceRecap } from '@/features/booking/components/recurring/resource-recap';
import { useRecurringFormFeedback } from '@/features/booking/components/recurring/use-recurring-form-feedback';
import { useRequirementText } from '@/features/booking/components/recurring/use-requirement-text';
import { RecurringSchedulePendingView } from './RecurringSchedulePendingView';

interface NewRecurringSchedulePageProps {
  /** The recurrence-eligible services, already filtered by the route. */
  readonly services: readonly HotsiteServiceResponse[];
  readonly tenantSlug: string;
  /** A pre-filled pattern (the renewal of an ending schedule); the blank form otherwise. */
  readonly initialDraft?: Partial<RecurringScheduleDraft>;
  /**
   * Set when the page was opened from a renewal link: the schedule being renewed (the banner and
   * `renewsScheduleId`), or null when the link could not be honored (the notice over the blank form).
   */
  readonly renewing?: RecurringBookingScheduleListItem | null;
  /** Which empty state to show when `services` is empty (TD49-S03). */
  readonly emptyReason?: NoRecurrenceServicesReason;
}

type Step = 'pattern' | 'review' | 'result';

// Only a created or pending schedule leaves nothing to lose: a conflict, a full cap and a failure
// keep the draft in state, and "Alterar padrão" brings it back.
function isSavedOutcome(outcome: CreateOutcome): boolean {
  return outcome.kind === 'ACTIVE' || outcome.kind === 'PENDING_APPROVAL';
}

/**
 * The whole creation flow on one route (M23-S17): the pattern, its review and every outcome are
 * states of this component, so the typed pattern is never lost between them.
 */
export function NewRecurringSchedulePage({
  services,
  tenantSlug,
  initialDraft,
  renewing,
  emptyReason,
}: NewRecurringSchedulePageProps): React.JSX.Element {
  const t = useTranslations('customer.recurringSchedules');
  const { timezone } = useFormatting();
  const topbarStatus = useCustomerTopbarStatus();
  const setBackHrefOverride = topbarStatus?.setBackHrefOverride;
  const setBackLabelOverride = topbarStatus?.setBackLabelOverride;
  const listHref = recurringScheduleListPath(tenantSlug);

  // The form opens with defaults (the first service, 09:00, the earliest start date) or a renewal's
  // prefill, so what would be lost is measured against the draft it opened with, not an empty one.
  const [openingDraft] = useState<RecurringScheduleDraft>(() => ({
    serviceId: services[0]?.id ?? '',
    resourceIds: [],
    daysOfWeek: [],
    startTime: '09:00',
    startsOn: earliestStartDate(new Date(), timezone),
    endsOn: '',
    ...initialDraft,
  }));
  const [draft, setDraft] = useState<RecurringScheduleDraft>(openingDraft);
  const [step, setStep] = useState<Step>('pattern');
  const [outcome, setOutcome] = useState<CreateOutcome | null>(null);
  const create = useCreateRecurringSchedule();

  useEffect(() => {
    setBackHrefOverride?.(listHref);
    setBackLabelOverride?.(t('backToList'));
    return () => {
      setBackHrefOverride?.(null);
      setBackLabelOverride?.(null);
    };
  }, [listHref, setBackHrefOverride, setBackLabelOverride, t]);

  const service = services.find((candidate) => candidate.id === draft.serviceId) ?? null;
  const needsResource = service !== null && choiceRequirements(service).length > 0;
  const resources = useRecurringResourceOptions(tenantSlug, draft.serviceId, needsResource);
  const text = useRequirementText();
  const feedback = useRecurringFormFeedback(service, draft);
  const { clear: clearFeedback, present } = feedback;
  // The pattern and the review hold the draft; a result that saved a schedule leaves nothing to
  // lose, while a conflict, a full cap or a failure keeps the draft in state and stays guarded.
  const patternDirty = useRecurringPatternDirty({
    service,
    options: resources.data,
    draft,
    initialDraft: openingDraft,
  });
  const saved = step === 'result' && outcome !== null && isSavedOutcome(outcome);
  const leaveGuard = useCustomerLeaveGuard(patternDirty && !saved, listHref);
  const discardDialog = (
    <UnsavedChangesDialog guard={leaveGuard} description={t('new.discardConfirmDescription')} />
  );

  // Any edit clears the previous refusal message and field marks: they described the pattern as it was.
  const handleChange = useCallback(
    (patch: Partial<RecurringScheduleDraft>) => {
      setDraft((current) => ({ ...current, ...patch }));
      clearFeedback();
    },
    [clearFeedback],
  );

  const formHeader =
    renewing === undefined ? undefined : <NewRecurringScheduleRenewalNotice renewing={renewing} />;
  const formTitle = renewing ? t('new.renewTitle') : undefined;

  if (service === null) {
    return (
      <NewRecurringScheduleForm
        services={services}
        tenantSlug={tenantSlug}
        draft={draft}
        onChange={handleChange}
        form={feedback}
        onReview={() => undefined}
        header={formHeader}
        emptyReason={emptyReason}
      />
    );
  }

  const issues = validateDraft(draft, service);
  // The review lists every resource: the picked one by name, an automatic one as such.
  const reviewResources = buildResourceRecap(service, draft, resources.data, text);

  function handleReview(): void {
    if (service === null) return;
    if (issues.length > 0) {
      present(issues, null);
      return;
    }
    // A renewal continues the customer's routine, so the backend exempts it from the booking window
    // and decides; checking here would refuse a renewal the backend accepts.
    const firstOccurrenceIssue = renewing
      ? null
      : checkFirstOccurrence(draft, service, new Date(), timezone);
    if (firstOccurrenceIssue !== null) {
      const firstOccurrenceRefusal = refusalForFirstOccurrence(firstOccurrenceIssue);
      present(issues, firstOccurrenceRefusal);
      return;
    }
    clearFeedback();
    setStep('review');
  }

  async function handleConfirm(): Promise<void> {
    if (service === null) return;
    const result = await create.mutateAsync(buildCreateRequest(draft, service, renewing?.id));
    if (result.kind === 'PATTERN_REFUSED') {
      present(issues, result.refusal);
      setStep('pattern');
      return;
    }
    setOutcome(result);
    setStep('result');
  }

  function handleChangePattern(): void {
    setOutcome(null);
    setStep('pattern');
  }

  const withDialog = (view: React.JSX.Element): React.JSX.Element => (
    <>
      {view}
      {discardDialog}
    </>
  );

  if (step === 'review') {
    return withDialog(
      <NewRecurringScheduleReview
        service={service}
        draft={draft}
        resources={reviewResources}
        submitting={create.isPending}
        onConfirm={() => void handleConfirm()}
        onBack={() => setStep('pattern')}
      />,
    );
  }

  if (step === 'result' && outcome !== null) {
    if (outcome.kind === 'PENDING_APPROVAL') {
      return (
        <RecurringSchedulePendingView
          tenantSlug={tenantSlug}
          schedule={{
            serviceName: service.name,
            recurrence: buildCreateRequest(draft, service).recurrence,
            startsOn: draft.startsOn,
            endsOn: draft.endsOn,
            approvalHoldExpiresAt: outcome.schedule.approvalHoldExpiresAt,
          }}
        />
      );
    }
    if (outcome.kind !== 'PATTERN_REFUSED') {
      return withDialog(
        <NewRecurringScheduleResult
          outcome={outcome}
          service={service}
          draft={draft}
          tenantSlug={tenantSlug}
          retrying={create.isPending}
          onChangePattern={handleChangePattern}
          onRetry={() => void handleConfirm()}
        />,
      );
    }
  }

  return withDialog(
    <NewRecurringScheduleForm
      services={services}
      tenantSlug={tenantSlug}
      draft={draft}
      onChange={handleChange}
      form={feedback}
      onReview={handleReview}
      onCancelClick={leaveGuard.handleCancelClick}
      header={formHeader}
      title={formTitle}
    />,
  );
}
