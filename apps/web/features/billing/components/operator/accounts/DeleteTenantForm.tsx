'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { BillingOperatorAccountDto } from '@ikaro/types';
import { ActionPane } from '@/shared/components/ui/action-pane';
import { Card, CardContent } from '@/shared/components/ui/card';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Label } from '@/shared/components/ui/label';
import { Textarea } from '@/shared/components/ui/textarea';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { useDeleteTenant } from '../../../hooks/useOperatorAccounts';
import { slugMatches, slugMismatchShown, typedSlugOf } from '../../../model/discard-outcome';
import { renderConfirmStrong } from '../../ConfirmBlock';
import { ConfirmPaneButtons } from '../../ConfirmPaneButtons';
import { TypedSlugField } from '../../TypedSlugField';
import { DeleteCopy } from './DeleteCopy';

const LIST = '/dashboard/platform/accounts';
const REASON_MAX = 500;

interface DeleteTenantFormProps {
  readonly account: BillingOperatorAccountDto;
  // Who is signed in, printed read-only as the audit actor. The name is the session's, never typed.
  readonly actorName: string;
}

// The confirmation of the operator's delete (UC-147): what is erased and kept, the typed address, a
// required reason, and a pane with the filled red action. The backend re-checks everything; a refusal
// flips the page to `DeleteRefusal` (the account is read again), a retryable failure stays in the pane.
export function DeleteTenantForm({
  account,
  actorName,
}: Readonly<DeleteTenantFormProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.page');
  const router = useRouter();
  const locale = useResolvedLocale();
  const remove = useDeleteTenant();
  const slug = account.slug ?? '';
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [reasonTouched, setReasonTouched] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);

  const reasonMissing = reason.trim() === '';
  const blocked = !slugMatches(typed, slug) || reasonMissing;
  const feedback = useMemo<FeedbackModel | null>(
    () =>
      failure === null
        ? null
        : {
            variant: 'error',
            title: t('delete.failureTitle'),
            body: resolveErrorMessageFromApiError(failure, locale),
            testId: 'delete-feedback',
          },
    [failure, locale, t],
  );

  async function onConfirm(): Promise<void> {
    setFailure(null);
    try {
      await remove.mutateAsync({
        tenantId: account.tenantId,
        reason: reason.trim(),
        confirmSlug: typedSlugOf(typed),
      });
      const query = new URLSearchParams({ done: 'delete', name: account.name ?? slug });
      router.push(`${LIST}?${query.toString()}`);
    } catch (error) {
      setFailure(error);
    }
  }

  const pending = remove.isPending;
  const buttons = (confirmTestId: string, backTestId: string) => (
    <ConfirmPaneButtons
      confirmLabel={t('delete.confirm')}
      pendingLabel={t('delete.confirming')}
      backLabel={t('delete.back')}
      backHref={LIST}
      pending={pending}
      confirmDisabled={blocked}
      onConfirm={() => void onConfirm()}
      confirmTestId={confirmTestId}
      backTestId={backTestId}
    />
  );
  return (
    <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:pb-0">
      <Card data-testid="delete-form">
        <CardContent className="space-y-4 p-5 lg:p-6">
          <DeleteCopy account={account} />
          <TypedSlugField
            id="delete-slug"
            submittingTestId="delete-submitting-hint"
            errorTestId="delete-slug-error"
            title={t('delete.slugLabel')}
            prompt={t.rich('delete.slugPrompt', { strong: renderConfirmStrong, slug })}
            hint={t('delete.slugHint')}
            mismatchText={t('delete.slugMismatch')}
            submittingText={t('delete.submittingHint')}
            value={typed}
            onChange={setTyped}
            disabled={pending}
            mismatch={slugMismatchShown(typed, slug)}
          />
          <div>
            <Label htmlFor="operator-reason">{t('reason.label')}</Label>
            <Textarea
              aria-required="true"
              id="operator-reason"
              value={reason}
              maxLength={REASON_MAX}
              readOnly={pending}
              aria-invalid={reasonTouched && reasonMissing}
              aria-describedby={
                reasonTouched && reasonMissing ? 'operator-reason-error' : undefined
              }
              onChange={(event) => setReason(event.target.value)}
              onBlur={() => setReasonTouched(true)}
              data-testid="operator-reason"
            />
            <p className="mt-1.5 text-xs text-gray-500">{t('reason.hint', { max: REASON_MAX })}</p>
            <FieldFeedback id="operator-reason-error">
              {reasonTouched && reasonMissing ? t('reasonRequired') : null}
            </FieldFeedback>
          </div>
          <p className="text-sm text-gray-600" data-testid="registered-as">
            {t('registeredAs', { name: actorName })}
          </p>
        </CardContent>
      </Card>
      <ActionPane
        actions={buttons('delete-confirm', 'delete-back')}
        mobileActions={buttons('delete-confirm-mobile', 'delete-back-mobile')}
        feedback={feedback}
      />
    </div>
  );
}
