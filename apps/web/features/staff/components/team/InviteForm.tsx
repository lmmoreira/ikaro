'use client';

import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { useEffect, useState, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { StaffErrorCode, type StaffRole } from '@ikaro/types';
import { useInviteStaff } from '@/features/staff/hooks/useStaff';
import { validateInviteForm } from '@/features/staff/invite-form';
import { Card, CardContent } from '@/shared/components/ui/card';
import { FIELD_INVALID_CLASS, FieldFeedback } from '@/shared/components/ui/field-feedback';
import { FormActionPane } from '@/shared/components/ui/form-action-pane';
import { useDashboardTopbarStatus } from '@/shells/dashboard/components/topbar-status-context';
import { useDashboardLeaveGuard } from '@/shells/dashboard/components/use-dashboard-leave-guard';
import { UnsavedChangesDialog } from '@/shared/components/UnsavedChangesDialog';
import { RoleSelectorField } from '@/features/staff/components/team/RoleSelectorField';
import { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import { extractProblemCode, resolveErrorMessage } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import { cn } from '@/shared/utils/cn';

export function InviteForm(): React.JSX.Element {
  const t = useTranslations('dashboard.teamPage');
  const commonT = useTranslations('common');
  const locale = useResolvedLocale();
  const router = useRouter();
  const inviteStaffMutation = useInviteStaff();
  const topbarStatus = useDashboardTopbarStatus();
  const setStaffRoleStatus = topbarStatus?.setStaffRoleStatus;
  const feedback = useFormFeedback();
  const { fieldProps, fieldErrors, fieldErrorId, edit, clear: clearFeedback } = feedback;
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('STAFF');
  const [isSubmittingLocal, setIsSubmittingLocal] = useState(false);

  const isSubmitting = isSubmittingLocal || inviteStaffMutation.isPending;
  const isDirty = firstName !== '' || lastName !== '' || email !== '' || role !== 'STAFF';
  const leaveGuard = useDashboardLeaveGuard(isDirty, '/dashboard/team');

  useEffect(() => {
    setStaffRoleStatus?.(role);
  }, [role, setStaffRoleStatus]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    clearFeedback();

    const validation = validateInviteForm({ firstName, lastName, email, role }, t);
    if (!validation.normalized) {
      feedback.setFieldErrors(validation.errors);
      return;
    }

    setIsSubmittingLocal(true);
    try {
      await inviteStaffMutation.mutateAsync(validation.normalized);
      router.push(`/dashboard/team?invited=${encodeURIComponent(validation.normalized.email)}`);
    } catch (err) {
      // The backend sends no `field` for an existing e-mail, so the code decides which input
      // carries it; every other failure is the form-level message under the buttons.
      const code = extractProblemCode(err);
      if (code === StaffErrorCode.ALREADY_EXISTS) {
        feedback.setFieldErrors({ email: resolveErrorMessage(code, locale) });
      } else {
        feedback.setFromApiError(err, locale);
      }
    } finally {
      setIsSubmittingLocal(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4 pb-28 lg:space-y-6 lg:pb-0">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <Card>
          <CardContent className="space-y-5 p-5 lg:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="invite-first-name">{t('firstNameLabel')}</Label>
                <Input
                  id="invite-first-name"
                  data-testid="invite-first-name-input"
                  type="text"
                  value={firstName}
                  onChange={(event) => edit(setFirstName)(event.target.value)}
                  placeholder={t('firstNamePlaceholder')}
                  {...fieldProps('firstName')}
                  className={cn(fieldErrors.firstName && FIELD_INVALID_CLASS)}
                />
                <FieldFeedback id={fieldErrorId('firstName')}>
                  {fieldErrors.firstName}
                </FieldFeedback>
              </div>
              <div>
                <Label htmlFor="invite-last-name">{t('lastNameLabel')}</Label>
                <Input
                  id="invite-last-name"
                  data-testid="invite-last-name-input"
                  type="text"
                  value={lastName}
                  onChange={(event) => edit(setLastName)(event.target.value)}
                  placeholder={t('lastNamePlaceholder')}
                  {...fieldProps('lastName')}
                  className={cn(fieldErrors.lastName && FIELD_INVALID_CLASS)}
                />
                <FieldFeedback id={fieldErrorId('lastName')}>{fieldErrors.lastName}</FieldFeedback>
              </div>
            </div>

            <div>
              <Label htmlFor="invite-email">{t('emailLabel')}</Label>
              <Input
                id="invite-email"
                data-testid="invite-email-input"
                type="email"
                value={email}
                onChange={(event) => edit(setEmail)(event.target.value)}
                placeholder={t('emailPlaceholder')}
                {...fieldProps('email')}
                className={cn(fieldErrors.email && FIELD_INVALID_CLASS)}
              />
              {fieldErrors.email ? (
                <FieldFeedback id={fieldErrorId('email')}>{fieldErrors.email}</FieldFeedback>
              ) : (
                <p className="mt-1.5 text-sm text-gray-500">{t('emailHint')}</p>
              )}
            </div>

            <RoleSelectorField staffRole={role} onSelect={edit(setRole)} />
          </CardContent>
        </Card>

        <FormActionPane
          submitLabel={isSubmitting ? commonT('loading') : t('inviteSubmit')}
          cancelLabel={commonT('cancel')}
          cancelHref="/dashboard/team"
          desktopSaveTestId="invite-submit-desktop"
          mobileSaveTestId="invite-submit-mobile"
          isSubmitting={isSubmitting}
          feedback={feedback.feedback}
          onCancelClick={leaveGuard.handleCancelClick}
        />
      </div>
      <UnsavedChangesDialog guard={leaveGuard} description={t('discardConfirmDescription')} />
    </form>
  );
}
