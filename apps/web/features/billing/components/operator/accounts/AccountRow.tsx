'use client';

import Link from 'next/link';
import { useContext } from 'react';
import { useTranslations } from 'next-intl';
import type { BillingOperatorAccountDto } from '@ikaro/types';
import { Badge, type BadgeTone } from '@/shared/components/ui/badge';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { getInitials } from '@/shared/utils/initials';
import { cn } from '@/shared/utils/cn';
import { createBillingFormatters, type BillingFormatters } from '../../../model/billing-format';
import {
  accountActionsOf,
  routeOfAction,
  situationOf,
  type AccountSituation,
} from '../../../model/account-actions';

// The five avatar colours of the row lists, cycled by the row's position.
const AVATAR_CLASSES = [
  'bg-blue-100 text-blue-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-700',
  'bg-violet-100 text-violet-700',
  'bg-rose-100 text-rose-700',
] as const;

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
      : t('detail.pastDueGrace', { days, date: f.instant(account.graceUntil) });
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
  const situation = situationOf(account);
  const actions = accountActionsOf(account, ownTenantId);
  const name = account.name ?? account.slug ?? account.tenantId;

  return (
    <li
      data-testid="account-row"
      data-tenant-id={account.tenantId}
      className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div
          aria-hidden="true"
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold',
            AVATAR_CLASSES[index % AVATAR_CLASSES.length],
          )}
        >
          {getInitials(name)}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">
            {isOwn ? t('own', { name }) : name}
            {account.slug !== null ? (
              <span className="ml-2 text-xs font-normal text-gray-500">@{account.slug}</span>
            ) : null}
          </p>
          <p className="text-[0.8125rem] text-gray-600">
            {isOwn ? t('detail.own') : situationLine(account, f, t)}
          </p>
          {isOwn ? null : <p className="text-xs text-gray-500">{chargeLine(account, f, t)}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
        <Badge variant={SITUATION_TONE[situation]} data-testid="account-status">
          {t(`status.${situation}`)}
        </Badge>
        {actions.length === 0 ? (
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
