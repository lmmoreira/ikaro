'use client';

import Link from 'next/link';
import { useContext } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingOperatorAccountDto, BillingOperatorPurgeJobDto } from '@ikaro/types';
import { Badge, type BadgeTone } from '@/shared/components/ui/badge';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { InitialsAvatar, avatarToneAt } from '@/shared/components/ui/initials-avatar';
import { PURGE_JOB_STATE, purgeJobStateOf } from '../../../model/purge-job-state';
import { isKnownPurgeStep } from '../../../model/purge-steps';
import { createBillingFormatters, type BillingFormatters } from '../../../model/billing-format';
import {
  accountActionsOf,
  deleteOfferOf,
  GRACE_TIMEZONE,
  routeOfAction,
  situationOf,
  type AccountSituation,
} from '../../../model/account-actions';

const SITUATION_TONE: Readonly<Record<AccountSituation, BadgeTone>> = {
  ACTIVE: 'success',
  TRIALING: 'info',
  PAST_DUE: 'warning',
  SUSPENDED: 'red',
  EXEMPT: 'violet',
};

interface AccountRowProps {
  readonly account: BillingOperatorAccountDto;
  readonly index: number;
  // The tenant of the signed-in session: Ikaro's own account, never acted on from here.
  readonly ownTenantId: string;
}

type Translate = ReturnType<typeof useTranslations>;

// The line under the name: where the account stands, in the words of its state. Every date is read
// in the owner's own time zone; an amount in the currency of the charge it belongs to.
function situationLine(
  account: BillingOperatorAccountDto,
  f: BillingFormatters,
  graceF: BillingFormatters,
  t: Translate,
): string {
  if (account.exempt) return t('detail.exempt');
  if (account.status === 'TRIALING') {
    return account.trialEndsAt === null
      ? t('detail.trialing')
      : t('detail.trialEnds', { date: f.instant(account.trialEndsAt) });
  }
  if (account.status === 'PAST_DUE') {
    const days = account.overdueDays ?? 0;
    return account.graceUntil === null
      ? t('detail.pastDue', { days })
      : t('detail.pastDueGrace', { days, date: graceF.instant(account.graceUntil) });
  }
  if (account.status === 'SUSPENDED') {
    const reason = t(`detail.suspendedBy.${account.suspensionReason ?? 'OPERATOR'}`);
    return account.suspendedAt === null
      ? reason
      : t('detail.suspended', { date: f.instant(account.suspendedAt), reason });
  }
  return t('detail.active');
}

// The second line: the charge that explains the state (an open recovery, an overdue charge, the last
// paid one), or that there is none yet.
function chargeLine(
  account: BillingOperatorAccountDto,
  f: BillingFormatters,
  t: Translate,
): string {
  const { openRecovery, lastCharge } = account;
  if (openRecovery !== null) {
    return t('detail.recoveryOpen', { amount: f.money(openRecovery.amountMinor) });
  }
  if (lastCharge === null) return t('detail.noCharge');
  const amount = f.money(lastCharge.amountMinor);
  if (lastCharge.status === 'PAID') {
    return t('detail.lastPaid', { amount, date: f.day(lastCharge.dueDate) });
  }
  return t('detail.overdueCharge', { amount, date: f.day(lastCharge.dueDate) });
}

// The job cell of a row: the state as a badge (running with its n/9, failed at the step, no progress),
// the provider warning, and the one way into the job: "Ver andamento". Retry is on that page, not here.
function PurgeJobCell({
  account,
  job,
}: Readonly<{
  account: BillingOperatorAccountDto;
  job: BillingOperatorPurgeJobDto;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts');
  const state = purgeJobStateOf(job);
  const step = job.failedParticipant;
  const label =
    state === 'FAILED' && step !== undefined
      ? t('purge.state.FAILED_AT', {
          step: isKnownPurgeStep(step) ? t(`purge.steps.${step}`) : step,
        })
      : t(`purge.state.${state}`, {
          done: job.completedParticipants,
          total: job.totalParticipants,
        });
  return (
    <>
      <Badge variant={PURGE_JOB_STATE[state].tone} data-testid="account-purge-state">
        {label}
      </Badge>
      {job.providerIncomplete ? (
        <Badge variant="warning" data-testid="account-provider-incomplete">
          {t('row.providerIncomplete')}
        </Badge>
      ) : null}
      <Link
        href={`/dashboard/platform/accounts/${account.tenantId}/purge?job=${encodeURIComponent(job.id)}`}
        data-testid="account-view-progress"
        className="text-[0.8125rem] font-semibold text-blue-600 hover:underline"
      >
        {t('row.viewProgress')}
      </Link>
    </>
  );
}

// "Excluir" when the backend does not offer it: disabled text, with the date it opens for an account
// suspended for less than 24 hours. Ikaro's own account has no such line ("Sem ações" says it all).
function DisabledDelete({
  availableAt,
  format,
}: Readonly<{
  availableAt: string | null;
  format: (instant: string) => string;
}>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts');
  return (
    <>
      <span
        className="text-[0.8125rem] font-semibold text-gray-400"
        data-testid="account-delete-disabled"
      >
        {t('action.delete')}
      </span>
      {availableAt === null ? null : (
        <span className="text-[0.8125rem] text-gray-500" data-testid="account-delete-available">
          {t('row.deleteAvailable', { date: format(availableAt) })}
        </span>
      )}
    </>
  );
}

export function AccountRow({
  account,
  index,
  ownTenantId,
}: Readonly<AccountRowProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts');
  const { locale, dateFormat, timezone } = useContext(FormattingContext);
  const isOwn = account.tenantId === ownTenantId;
  const currency = (account.openRecovery ?? account.lastCharge)?.currency ?? 'BRL';
  const f = createBillingFormatters({ locale, dateFormat, currency, timezone });
  const graceF = createBillingFormatters({
    locale,
    dateFormat,
    currency,
    timezone: GRACE_TIMEZONE,
  });
  const situation = situationOf(account);
  const actions = accountActionsOf(account, ownTenantId);
  const deleteOffer = deleteOfferOf(account, ownTenantId);
  const name = account.name ?? account.slug ?? account.tenantId;

  return (
    <li
      data-testid="account-row"
      data-tenant-id={account.tenantId}
      className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <InitialsAvatar name={name} tone={avatarToneAt(index)} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">
            {isOwn ? t('own', { name }) : name}
            {account.slug !== null ? (
              <span className="ml-2 text-xs font-normal text-gray-500">@{account.slug}</span>
            ) : null}
          </p>
          <p className="text-[0.8125rem] text-gray-600">
            {isOwn ? t('detail.own') : situationLine(account, f, graceF, t)}
          </p>
          {isOwn ? null : <p className="text-xs text-gray-500">{chargeLine(account, f, t)}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
        <Badge variant={SITUATION_TONE[situation]} data-testid="account-status">
          {t(`status.${situation}`)}
        </Badge>
        {account.purgeJob === null ? null : (
          <PurgeJobCell account={account} job={account.purgeJob} />
        )}
        {deleteOffer.kind === 'disabled' ? (
          <DisabledDelete availableAt={deleteOffer.availableAt} format={f.instant} />
        ) : null}
        {deleteOffer.kind === 'none' ? (
          <span className="text-[0.8125rem] text-gray-400">{t('noActions')}</span>
        ) : (
          actions.map((action) => (
            <Link
              key={action}
              href={`/dashboard/platform/accounts/${account.tenantId}/${routeOfAction(action)}`}
              data-testid="account-action"
              data-action={action}
              className="text-[0.8125rem] font-semibold text-blue-600 hover:underline"
            >
              {t(`action.${action}`)}
            </Link>
          ))
        )}
      </div>
    </li>
  );
}
