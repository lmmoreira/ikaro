'use client';

import { Label } from '@/shared/components/ui/label';
import { Textarea } from '@/shared/components/ui/textarea';
import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { submitBookingInfoAsCustomer } from '@/features/booking/api/customer';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';
import { FIELD_INVALID_CLASS, FieldFeedback } from '@/shared/components/ui/field-feedback';
import type { FeedbackModel } from '@/shared/components/ui/feedback-message';
import { useFormFeedback } from '@/shared/lib/feedback/use-form-feedback';
import { cn } from '@/shared/utils/cn';
import { UnsavedChangesDialog } from '@/shared/components/UnsavedChangesDialog';
import { useCustomerLeaveGuard } from '../use-customer-leave-guard';
import { CustomerPhotoUpload } from './CustomerPhotoUpload';

/** The submit button lives in the action pane, so it names the form it submits. */
export const INFO_FORM_ID = 'info-response-form';

interface UseInfoSubmitOptions {
  readonly bookingId: string;
  readonly onSubmitted: () => void;
}

export interface InfoSubmitController {
  readonly form: ReturnType<typeof useFormFeedback>;
  readonly message: string;
  readonly photoUrls: string[];
  readonly isSubmitting: boolean;
  readonly failed: boolean;
  /** A typed answer, a photo or an upload still in flight: what a leave would throw away. */
  readonly isDirty: boolean;
  readonly feedback: FeedbackModel | null;
  readonly changeMessage: (value: string) => void;
  readonly setPhotoUrls: (filePaths: string[]) => void;
  readonly setPhotosUploading: (uploading: boolean) => void;
  readonly submit: () => Promise<void>;
}

/**
 * The state of the customer's answer to an information request. The fields render in the page
 * (`InfoSubmitForm`), the submit button and the failure message render in the action pane, so
 * the page owns this hook and hands it to both.
 */
export function useInfoSubmit({
  bookingId,
  onSubmitted,
}: UseInfoSubmitOptions): InfoSubmitController {
  const t = useTranslations('customer.infoSubmit');
  const form = useFormFeedback();
  const [message, setMessage] = useState('');
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [photosUploading, setPhotosUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  // The form opens empty, so any text (whitespace is nothing to retype) or photo is an edit.
  const isDirty = message.trim().length > 0 || photoUrls.length > 0 || photosUploading;

  async function submit(): Promise<void> {
    if (message.trim().length === 0) {
      form.setFieldErrors({ response: t('validationError') });
      return;
    }
    form.clear();
    setFailed(false);
    setIsSubmitting(true);
    try {
      await submitBookingInfoAsCustomer(bookingId, message.trim(), photoUrls);
      onSubmitted();
    } catch {
      form.setError(t('submitError'));
      setFailed(true);
      setIsSubmitting(false);
    }
  }

  function changeMessage(value: string): void {
    form.clear();
    setMessage(value);
  }

  const feedback: FeedbackModel | null =
    form.feedback === null ? null : { ...form.feedback, testId: 'info-submit-error' };

  return {
    form,
    message,
    photoUrls,
    isSubmitting,
    failed,
    isDirty,
    feedback,
    changeMessage,
    setPhotoUrls,
    setPhotosUploading,
    submit,
  };
}

interface InfoSubmitButtonProps {
  readonly controller: InfoSubmitController;
}

export function InfoSubmitButton({ controller }: InfoSubmitButtonProps): React.JSX.Element {
  const t = useTranslations('customer.infoSubmit');
  let label = t('submit');
  if (controller.isSubmitting) label = t('submitting');
  else if (controller.failed) label = t('retry');

  return (
    <Button
      type="submit"
      form={INFO_FORM_ID}
      className="w-full"
      data-testid="info-submit-button"
      disabled={controller.isSubmitting}
    >
      {label}
    </Button>
  );
}

interface InfoSubmitFormProps {
  readonly infoRequestMessage: string;
  readonly controller: InfoSubmitController;
}

export function InfoSubmitForm({
  infoRequestMessage,
  controller,
}: InfoSubmitFormProps): React.JSX.Element {
  const t = useTranslations('customer.infoSubmit');
  const tItem = useTranslations('customer.bookingItem');
  const responseId = useId();
  const { form } = controller;
  const responseError = form.fieldErrors.response;

  return (
    <>
      <Card
        className="rounded-xl border-blue-200 bg-blue-50 p-4 shadow-none"
        data-testid="info-request-message"
      >
        <p className="text-sm font-semibold text-blue-900">{tItem('infoNeeded')}</p>
        <p className="mt-1 text-sm leading-relaxed text-blue-900">{infoRequestMessage}</p>
      </Card>

      <form
        id={INFO_FORM_ID}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void controller.submit();
        }}
      >
        <Card className="flex flex-col gap-3 rounded-xl border-gray-100 p-4 shadow-none">
          <div>
            <Label htmlFor={responseId} className="mb-0">
              {t('label')}
            </Label>
            <Textarea
              id={responseId}
              data-testid="info-response-textarea"
              value={controller.message}
              onChange={(event) => controller.changeMessage(event.target.value)}
              disabled={controller.isSubmitting}
              rows={4}
              className={cn('mt-1.5', responseError && FIELD_INVALID_CLASS)}
              {...form.fieldProps('response')}
            />
            {responseError && (
              <div data-testid="info-validation-error">
                <FieldFeedback id={form.fieldErrorId('response')}>{responseError}</FieldFeedback>
              </div>
            )}
          </div>

          <CustomerPhotoUpload
            value={controller.photoUrls}
            onChange={controller.setPhotoUrls}
            onUploadingChange={controller.setPhotosUploading}
          />
        </Card>
      </form>
    </>
  );
}

interface InfoResponseLeaveGuardProps {
  readonly controller: InfoSubmitController;
  /** Where the topbar back leads: the page's own back target. */
  readonly leaveHref: string;
}

/**
 * The unsaved-changes guard of the answer form: the topbar back asks while an answer or a photo is
 * held, and the browser prompts on a reload or close. It is mounted only while the fields are on
 * screen, so every other status of the booking keeps the plain topbar link, and a sent answer
 * unmounts it. `Cancelar solicitação` is an entry action that cancels the booking, and is not
 * guarded (journeys/customer/prototypes/form-actions/06-info-response-dirty-dialog.html).
 */
export function InfoResponseLeaveGuard({
  controller,
  leaveHref,
}: InfoResponseLeaveGuardProps): React.JSX.Element {
  const t = useTranslations('customer.infoSubmit');
  const guard = useCustomerLeaveGuard(controller.isDirty, leaveHref);
  return <UnsavedChangesDialog guard={guard} description={t('discardConfirmDescription')} />;
}
