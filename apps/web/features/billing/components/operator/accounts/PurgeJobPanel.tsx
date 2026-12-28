'use client';

import Link from 'next/link';
import { useContext, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingOperatorAccountDto, BillingOperatorPurgeJobDto } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import type { BadgeTone } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent } from '@/shared/components/ui/card';
import { FeedbackMessage, type FeedbackModel } from '@/shared/components/ui/feedback-message';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';
import { usePurgeJobProgress, useRetryPurge } from '../../../hooks/useOperatorAccounts';
import { createBillingFormatters } from '../../../model/billing-format';
import {
  PURGE_JOB_STATE,
  purgeJobForLink,
  purgeJobStateOf,
  type PurgeJobState,
} from '../../../model/purge-job-state';
import { PurgeSkeleton } from './PurgeSkeleton';
import { PurgeStepList } from './PurgeStepList';

const LIST = '/dashboard/platform/accounts';

const TITLE_KEY: Readonly<Record<PurgeJobState, string>> = {
  IN_PROGRESS: 'inProgressTitle',
  STALLED: 'stalledTitle',
  FAILED: 'failedTitle',
  COMPLETED: 'completedTitle',
};

interface PurgeJobPanelProps {
  readonly tenantId: string;
  // The job the link named (`?job=`): the tenant alone does not say which job is meant.
  readonly jobId: string;
}

function Fact({ label, value }: Readonly<{ label: string; value: string }>): React.JSX.Element {
  return (
    <div className="flex justify-between gap-4 py-2 text-sm">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-right text-gray-900">{value}</dd>
    </div>
  );
}

function JobCard({
  account,
  job,
  state,
}: Readonly<{
  account: BillingOperatorAccountDto;
  job: BillingOperatorPurgeJobDto;
  state: PurgeJobState;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.purge');
  const { locale, dateFormat, timezone } = useContext(FormattingContext);
  const f = createBillingFormatters({ locale, dateFormat, currency: 'BRL', timezone });
  const completed = state === 'COMPLETED';
  const reason = t.has(`reasons.${job.reason}`) ? t(`reasons.${job.reason}`) : job.reason;
  const failure = [job.failureCode, job.failureConstraint].filter(Boolean).join(' · ');
  return (
    <Card data-testid={completed ? 'purge-completed' : 'purge-panel'}>
      <CardContent className="space-y-4 p-5 lg:p-6">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-gray-900">{t(TITLE_KEY[state])}</h2>
          {account.name === null ? null : (
            <p className="text-sm text-gray-500">
              {account.name}
              {account.slug === null ? '' : ` · @${account.slug}`}
            </p>
          )}
        </div>
        {completed ? <p className="text-sm text-gray-700">{t('completedBody')}</p> : null}
        <dl className="divide-y divide-border">
          <Fact label={t('reasonLabel')} value={reason} />
          <Fact label={t('requestedAt')} value={f.instant(job.requestedAt)} />
          <Fact
            label={t('progressLabel')}
            value={t('progress', { done: job.completedParticipants, total: job.totalParticipants })}
          />
          {state === 'FAILED' && failure !== '' ? (
            <Fact label={t('errorLabel')} value={failure} />
          ) : null}
        </dl>
        {state === 'FAILED' && failure !== '' ? (
          <p className="text-xs text-gray-500">{t('errorHint')}</p>
        ) : null}
        <div className="space-y-1">
          <h3 className="text-[0.6875rem] font-bold uppercase tracking-wider text-gray-500">
            {t('stepsTitle')}
          </h3>
          <PurgeStepList job={job} />
        </div>
        {completed ? null : <p className="text-xs text-gray-500">{t('rootNote')}</p>}
        {state === 'STALLED' ? <p className="text-sm text-gray-700">{t('stalledHint')}</p> : null}
        {job.providerIncomplete ? (
          <p className="text-sm text-gray-700" data-testid="purge-provider-warning">
            {t('providerWarning')}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function PaneButtons({
  canRetry,
  completed,
  pending,
  onRetry,
  mobile,
}: Readonly<{
  canRetry: boolean;
  completed: boolean;
  pending: boolean;
  onRetry: () => void;
  mobile: boolean;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.purge');
  return (
    <div className="flex flex-col gap-2">
      {canRetry ? (
        <Button
          type="button"
          className="w-full"
          disabled={pending}
          onClick={onRetry}
          data-testid={mobile ? 'purge-retry-mobile' : 'purge-retry'}
        >
          {pending ? t('retrying') : t('retry')}
        </Button>
      ) : null}
      <Button asChild variant="outline" className="w-full">
        <Link href={LIST} data-testid={mobile ? 'purge-back-mobile' : 'purge-back'}>
          {completed ? t('backToList') : t('back')}
        </Link>
      </Button>
    </div>
  );
}

function Unavailable(): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.purge');
  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <Card data-testid="purge-unavailable">
        <CardContent className="space-y-2 p-5 lg:p-6">
          <h2 className="text-lg font-bold text-gray-900">{t('unavailableTitle')}</h2>
          <p className="text-sm leading-6 text-gray-700">{t('unavailableBody')}</p>
        </CardContent>
      </Card>
      <ActionPane
        actions={
          <PaneButtons
            canRetry={false}
            completed
            pending={false}
            onRetry={() => undefined}
            mobile={false}
          />
        }
        mobileActions={
          <PaneButtons
            canRetry={false}
            completed
            pending={false}
            onRetry={() => undefined}
            mobile
          />
        }
      />
    </div>
  );
}

function JobView({
  account,
  job,
  refreshFailed,
}: Readonly<{
  account: BillingOperatorAccountDto;
  job: BillingOperatorPurgeJobDto;
  refreshFailed: boolean;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.purge');
  const tPage = useTranslations('dashboard.platform.accounts.page');
  const locale = useResolvedLocale();
  const retry = useRetryPurge();
  const [feedback, setFeedback] = useState<FeedbackModel | null>(null);
  const state = purgeJobStateOf(job);
  const { canRetry } = PURGE_JOB_STATE[state];

  // The message is the `202`'s (or the refusal's), never what the refresh that follows reads: a refresh
  // that fails leaves the old job on screen and claims no restart.
  async function onRetry(): Promise<void> {
    setFeedback(null);
    try {
      await retry.mutateAsync(account.tenantId);
      setFeedback({
        variant: 'success',
        title: t('retrySuccessTitle'),
        body: t('retrySuccessBody'),
        testId: 'purge-feedback',
      });
    } catch (error) {
      setFeedback({
        variant: 'error',
        title: t('retryFailureTitle'),
        body: resolveErrorMessageFromApiError(error, locale),
        testId: 'purge-feedback',
      });
    }
  }

  const buttons = (mobile: boolean) => (
    <PaneButtons
      canRetry={canRetry}
      completed={state === 'COMPLETED'}
      pending={retry.isPending}
      onRetry={() => void onRetry()}
      mobile={mobile}
    />
  );
  // A read that failed after the card was drawn leaves the old job on screen: say so, unless the retry
  // itself was refused (that message names the cause).
  const staleNotice: FeedbackModel = {
    variant: 'error',
    title: tPage('loadErrorTitle'),
    body: tPage('loadErrorBody'),
    testId: 'purge-refresh-error',
  };
  const shown = refreshFailed && feedback?.variant !== 'error' ? staleNotice : feedback;
  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <JobCard account={account} job={job} state={state} />
      <ActionPane actions={buttons(false)} mobileActions={buttons(true)} feedback={shown} />
    </div>
  );
}

const UNAVAILABLE_TONE: BadgeTone = 'neutral';

// The progress of one purge job (UC-149): the account is read by its exact tenant id and shown only when
// its job is the one the link named. A missing, different or absent result is "unavailable", never
// success. Polls while the job runs; a completed job is one terminal card, also after a reload.
export function PurgeJobPanel({
  tenantId,
  jobId,
}: Readonly<PurgeJobPanelProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts');
  const query = usePurgeJobProgress(tenantId, jobId);

  if (query.data === undefined) {
    if (!query.isError) return <PurgeSkeleton />;
    return (
      <Card>
        <CardContent className="p-5 lg:p-6">
          <FeedbackMessage
            title={t('page.loadErrorTitle')}
            onRetry={() => void query.refetch()}
            retryLabel={t('page.retry')}
            testId="purge-load-error"
          >
            {t('page.loadErrorBody')}
          </FeedbackMessage>
        </CardContent>
      </Card>
    );
  }
  const account = query.data;
  const job = account === null ? null : purgeJobForLink(account.purgeJob, jobId);
  if (account === null || job === null) {
    return (
      <>
        <TopbarStatusBadge label={t('purge.unavailableBadge')} tone={UNAVAILABLE_TONE} />
        <Unavailable />
      </>
    );
  }
  const state = purgeJobStateOf(job);
  return (
    <>
      <TopbarStatusBadge
        label={t(`purge.state.${state}`, {
          done: job.completedParticipants,
          total: job.totalParticipants,
        })}
        tone={PURGE_JOB_STATE[state].tone}
      />
      <JobView account={account} job={job} refreshFailed={query.isError} />
    </>
  );
}
