'use client';

import { useContext, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { BillingOperatorAccountDto } from '@ikaro/types';
import { Card, CardContent } from '@/shared/components/ui/card';
import { FeedbackMessage, type FeedbackModel } from '@/shared/components/ui/feedback-message';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { FormActionPane } from '@/shared/components/ui/form-action-pane';
import { Label } from '@/shared/components/ui/label';
import { Textarea } from '@/shared/components/ui/textarea';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { toISODateInTimezone } from '@/shared/lib/formatting/date-utils';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { createBillingFormatters } from '../../../model/billing-format';
import { TopbarStatusBadge } from '@/shells/dashboard/components/TopbarStatusBadge';
import type { BadgeTone } from '@/shared/components/ui/badge';
import { OperatorDateField } from '../OperatorDateField';
import { useOperatorAccount, useOperatorAccountWrite } from '../../../hooks/useOperatorAccounts';
import {
  deleteRefusalOf,
  earliestGraceInstant,
  endOfDayInstant,
  GRACE_TIMEZONE,
  situationOf,
  type AccountSituation,
} from '../../../model/account-actions';
import type { PlatformAccountAction } from '@/shells/dashboard/model/platform-route';
import { useTenant } from '@/providers/tenant-provider';
import { DeleteRefusal } from './DeleteRefusal';
import { DeleteTenantForm } from './DeleteTenantForm';

const LIST = '/dashboard/platform/accounts';
const REASON_MAX = 500;

const SITUATION_TONE: Readonly<Record<AccountSituation, BadgeTone>> = {
  ACTIVE: 'success',
  TRIALING: 'info',
  PAST_DUE: 'warning',
  SUSPENDED: 'red',
  EXEMPT: 'violet',
};

// The delete page is a form of its own (`DeleteTenantForm`); the purge progress is another page.
type FormAction = Exclude<PlatformAccountAction, 'delete' | 'purge'>;

interface AccountActionPageProps {
  readonly tenantId: string;
  readonly action: Exclude<PlatformAccountAction, 'purge'>;
  // Who is signed in, printed read-only as the audit actor. The name is the session's, never typed.
  readonly actorName: string;
}

// The word each action finishes with on the list (`?done=`): setting and clearing `exempt` differ.
function doneKeyOf(action: FormAction, account: BillingOperatorAccountDto): string {
  return action === 'exempt' && account.exempt ? 'clearExempt' : action;
}

// The copy variant of the page: the `exempt` page reads the account's own flag.
function variantOf(action: FormAction, account: BillingOperatorAccountDto): string {
  return doneKeyOf(action, account);
}

interface FormProps {
  readonly account: BillingOperatorAccountDto;
  readonly action: FormAction;
  readonly actorName: string;
}

function ActionForm({ account, action, actorName }: Readonly<FormProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.page');
  const router = useRouter();
  const locale = useResolvedLocale();
  const { locale: formatLocale, dateFormat, timezone } = useContext(FormattingContext);
  const write = useOperatorAccountWrite();
  const variant = variantOf(action, account);
  const [reason, setReason] = useState('');
  const [graceDay, setGraceDay] = useState('');
  const [fieldError, setFieldError] = useState<'reason' | 'date' | null>(null);
  const [failure, setFailure] = useState<unknown>(null);

  // Display only: the backend decides what is too early (409 BILLING_GRACE_NOT_ALLOWED).
  const earliest = useMemo(
    () => earliestGraceInstant(account.pastDueSince, account.graceUntil),
    [account.pastDueSince, account.graceUntil],
  );
  const earliestDay = earliest === null ? undefined : toISODateInTimezone(earliest, GRACE_TIMEZONE);
  const earliestLabel =
    earliestDay === undefined
      ? ''
      : createBillingFormatters({
          locale: formatLocale,
          dateFormat,
          currency: 'BRL',
          timezone,
        }).day(earliestDay);

  const feedback: FeedbackModel | null = useMemo(() => {
    if (fieldError === 'reason') {
      return {
        variant: 'error',
        title: t(`${variant}.failureTitle`),
        body: t('reasonRequired'),
        testId: 'account-action-feedback',
      };
    }
    if (fieldError === 'date') {
      return {
        variant: 'error',
        title: t(`${variant}.failureTitle`),
        body: t('dateRequired'),
        testId: 'account-action-feedback',
      };
    }
    if (failure === null) return null;
    return {
      variant: 'error',
      title: t(`${variant}.failureTitle`),
      body: resolveErrorMessageFromApiError(failure, locale),
      testId: 'account-action-feedback',
    };
  }, [fieldError, failure, locale, t, variant]);

  async function onSubmit(event: React.SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setFailure(null);
    const trimmed = reason.trim();
    if (trimmed === '') return setFieldError('reason');
    if (action === 'grace' && graceDay === '') return setFieldError('date');
    setFieldError(null);
    const graceUntil = action === 'grace' ? endOfDayInstant(graceDay, GRACE_TIMEZONE) : undefined;
    try {
      const result = await write.mutateAsync({
        action,
        tenantId: account.tenantId,
        reason: trimmed,
        graceUntil,
        exempt: action === 'exempt' ? !account.exempt : undefined,
      });
      const name = account.name ?? account.slug ?? '';
      const until = result.graceUntil ?? graceUntil ?? '';
      const query = new URLSearchParams({ done: doneKeyOf(action, account), name, until });
      router.push(`${LIST}?${query.toString()}`);
    } catch (error) {
      setFailure(error);
    }
  }

  return (
    <form
      onSubmit={(event) => void onSubmit(event)}
      noValidate
      className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0"
    >
      <Card>
        <CardContent className="space-y-4 p-5 lg:p-6">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-gray-900">{t(`${variant}.question`)}</h2>
            <p className="text-sm text-gray-500">
              {account.name ?? account.slug}
              {account.slug === null ? '' : ` · @${account.slug}`}
            </p>
          </div>
          <p className="text-sm leading-6 text-gray-700">{t(`${variant}.explain`)}</p>

          {action === 'grace' ? (
            <div>
              <Label htmlFor="grace-until">{t('grace.label')}</Label>
              <OperatorDateField
                id="grace-until"
                testId="grace-until"
                value={graceDay}
                min={earliestDay}
                invalid={fieldError === 'date'}
                errorId="grace-until-error"
                onChange={setGraceDay}
              />
              <p className="mt-1.5 text-xs text-gray-500">
                {earliestDay === undefined
                  ? t('grace.hintNoMin')
                  : t('grace.hint', { date: earliestLabel })}
              </p>
              <FieldFeedback id="grace-until-error">
                {fieldError === 'date' ? t('dateRequired') : null}
              </FieldFeedback>
            </div>
          ) : null}

          <div>
            <Label htmlFor="operator-reason">{t('reason.label')}</Label>
            <Textarea
              id="operator-reason"
              value={reason}
              maxLength={REASON_MAX}
              aria-invalid={fieldError === 'reason'}
              aria-describedby={fieldError === 'reason' ? 'operator-reason-error' : undefined}
              onChange={(event) => setReason(event.target.value)}
              data-testid="operator-reason"
            />
            <p className="mt-1.5 text-xs text-gray-500">{t('reason.hint', { max: REASON_MAX })}</p>
            <FieldFeedback id="operator-reason-error">
              {fieldError === 'reason' ? t('reasonRequired') : null}
            </FieldFeedback>
          </div>

          <p className="text-sm text-gray-600" data-testid="registered-as">
            {t('registeredAs', { name: actorName })}
          </p>
        </CardContent>
      </Card>
      <FormActionPane
        submitLabel={t(`${variant}.confirm`)}
        cancelLabel={t('cancel')}
        cancelHref={LIST}
        desktopSaveTestId="account-action-confirm"
        mobileSaveTestId="account-action-confirm-mobile"
        isSubmitting={write.isPending}
        feedback={feedback}
      />
    </form>
  );
}

// The delete page shows the form only when the backend would accept it, and the refusal otherwise.
function DeleteContent({
  account,
  actorName,
}: Readonly<Omit<FormProps, 'action'>>): React.JSX.Element {
  const { tenantId: ownTenantId } = useTenant();
  const refusal = deleteRefusalOf(account, ownTenantId);
  return refusal === null ? (
    <DeleteTenantForm account={account} actorName={actorName} />
  ) : (
    <DeleteRefusal account={account} refusal={refusal} />
  );
}

function Skeleton(): React.JSX.Element {
  return (
    <div
      aria-busy="true"
      data-testid="account-action-skeleton"
      className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
    >
      <div className="h-72 animate-pulse rounded-lg bg-gray-100" />
      <div className="hidden h-32 animate-pulse rounded-lg bg-gray-100 lg:block" />
    </div>
  );
}

// One confirmation page per operator case (UC-111, UC-137): the account it acts on, what the case does,
// a required reason and, for the grace case, the new date. The page states the account it READ just
// now; the backend still decides, and its typed refusal is the pane's message.
export function AccountActionPage({
  tenantId,
  action,
  actorName,
}: Readonly<AccountActionPageProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.page');
  const query = useOperatorAccount(tenantId);

  if (query.isError) {
    return (
      <Card>
        <CardContent className="p-5 lg:p-6">
          <FeedbackMessage
            title={t('loadErrorTitle')}
            onRetry={() => void query.refetch()}
            retryLabel={t('retry')}
            testId="account-action-load-error"
          >
            {t('loadErrorBody')}
          </FeedbackMessage>
        </CardContent>
      </Card>
    );
  }
  if (query.data === undefined) return <Skeleton />;
  if (query.data === null) {
    return (
      <Card>
        <CardContent className="p-5 lg:p-6">
          <FeedbackMessage title={t('notFoundTitle')} testId="account-action-not-found">
            {t('notFoundBody')}
          </FeedbackMessage>
        </CardContent>
      </Card>
    );
  }
  const situation = situationOf(query.data);
  return (
    <>
      <TopbarStatusBadge label={t(`status.${situation}`)} tone={SITUATION_TONE[situation]} />
      {action === 'delete' ? (
        <DeleteContent account={query.data} actorName={actorName} />
      ) : (
        <ActionForm account={query.data} action={action} actorName={actorName} />
      )}
    </>
  );
}
