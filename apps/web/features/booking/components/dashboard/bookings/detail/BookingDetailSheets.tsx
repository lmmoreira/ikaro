'use client';

import { useTranslations } from 'next-intl';
import type { ValidationProblemDetail } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { resolveErrorMessage } from '@/shared/lib/i18n/resolve-error-message';
import type { SupportedLocale } from '@/shared/lib/i18n/get-messages';
import {
  useCancelBooking,
  useCorrectNoShow,
  useMarkNoShow,
  useRejectBooking,
  useRequestMoreInfo,
} from '@/features/booking/hooks/useBookingMutations';
import {
  resolveCorrectFailureState,
  resolveNoShowFailureState,
  type CorrectNoShowFailureState,
  type NoShowFailureState,
} from '@/features/booking/model/booking-no-show';
import { useOpenGeneration } from '@/shared/lib/dialog/use-open-generation';
import type { BookingDetailSheetState } from '@/features/booking/model/booking-detail-state';
import { AdminCancelBookingSheet } from '../sheets/AdminCancelBookingSheet';
import { CorrectNoShowSheet } from '../sheets/CorrectNoShowSheet';
import { NoShowSheet } from '../sheets/NoShowSheet';
import { RejectBookingSheet } from '../sheets/RejectBookingSheet';
import { RequestInfoSheet } from '../sheets/RequestInfoSheet';

function extractValidationMessage(
  err: unknown,
  field: string,
  locale: SupportedLocale,
): string | null {
  if (!(err instanceof ApiError) || err.status !== 400) return null;
  const data = err.data as ValidationProblemDetail | undefined;
  const violation = data?.violations?.find((item) => item.field === field);
  return violation ? resolveErrorMessage(violation.code, locale, violation.params) : null;
}

interface BookingDetailSheetsProps {
  readonly bookingId: string;
  readonly contactName: string;
  // UC-074 correction copy: the points it awards (null for a guest) and the services it names.
  readonly correctionPoints: number | null;
  readonly correctionServices: string;
  readonly sheetState: BookingDetailSheetState;
  readonly isSubmitting: boolean;
  readonly locale: SupportedLocale;
  readonly onClose: () => void;
  readonly onSubmittingStart: () => void;
  readonly onRejected: (reason: string) => void;
  readonly onInfoRequested: (message: string) => void;
  readonly onCancelled: (reason?: string) => void;
  readonly onSettleError: (message: string, isValidationError: boolean) => void;
  readonly onNoShowMarked: () => void;
  readonly onNoShowFailed: (state: NoShowFailureState) => void;
  readonly onNoShowCorrected: () => void;
  readonly onCorrectFailed: (state: CorrectNoShowFailureState) => void;
}

// Extracted from BookingDetailPage (TD37-S5A) — the 3 admin action sheets and their submit/
// validation-error routing are a self-contained concern, unrelated to the main banner or aside
// card around them.
export function BookingDetailSheets({
  bookingId,
  contactName,
  correctionPoints,
  correctionServices,
  sheetState,
  isSubmitting,
  locale,
  onClose,
  onSubmittingStart,
  onRejected,
  onInfoRequested,
  onCancelled,
  onSettleError,
  onNoShowMarked,
  onNoShowFailed,
  onNoShowCorrected,
  onCorrectFailed,
}: BookingDetailSheetsProps): React.JSX.Element {
  const t = useTranslations('dashboard.bookingDetail');
  const rejectBookingMutation = useRejectBooking();
  const requestMoreInfoMutation = useRequestMoreInfo();
  const cancelBookingMutation = useCancelBooking();
  const markNoShowMutation = useMarkNoShow();
  const correctNoShowMutation = useCorrectNoShow();
  // The sheets stay mounted so each one leaves with its exit animation; a fresh state per opening
  // comes from a key that changes when a sheet opens, never when it closes.
  const generation = useOpenGeneration(sheetState !== null);

  return (
    <>
      <RejectBookingSheet
        key={`reject-${generation}`}
        open={sheetState === 'reject'}
        isSubmitting={isSubmitting}
        onClose={onClose}
        onSubmit={async (reason) => {
          onSubmittingStart();
          try {
            await rejectBookingMutation.mutateAsync({ id: bookingId, body: { reason } });
            onRejected(reason);
          } catch (err) {
            const validationMessage = extractValidationMessage(err, 'reason', locale);
            const message = validationMessage ?? t('rejectError');
            onSettleError(message, validationMessage !== null);
            throw new Error(message);
          }
        }}
      />

      <RequestInfoSheet
        key={`info-${generation}`}
        open={sheetState === 'info'}
        isSubmitting={isSubmitting}
        onClose={onClose}
        onSubmit={async (message) => {
          onSubmittingStart();
          try {
            await requestMoreInfoMutation.mutateAsync({ id: bookingId, body: { message } });
            onInfoRequested(message);
          } catch (err) {
            const validationMessage = extractValidationMessage(err, 'message', locale);
            const errorMessage = validationMessage ?? t('requestInfoError');
            onSettleError(errorMessage, validationMessage !== null);
            throw new Error(errorMessage);
          }
        }}
      />

      <AdminCancelBookingSheet
        key={`cancel-${generation}`}
        open={sheetState === 'cancel'}
        isSubmitting={isSubmitting}
        onClose={onClose}
        onSubmit={async (reason) => {
          onSubmittingStart();
          try {
            await cancelBookingMutation.mutateAsync({
              id: bookingId,
              ...(reason ? { body: { reason } } : {}),
            });
            onCancelled(reason);
          } catch {
            onSettleError(t('cancelError'), false);
            throw new Error(t('cancelError'));
          }
        }}
      />

      <NoShowSheet
        key={`no-show-${generation}`}
        open={sheetState === 'no-show'}
        isSubmitting={isSubmitting}
        contactName={contactName}
        onClose={onClose}
        onSubmit={async (reason) => {
          onSubmittingStart();
          try {
            await markNoShowMutation.mutateAsync({
              id: bookingId,
              ...(reason ? { body: { reason } } : {}),
            });
            onNoShowMarked();
          } catch (err) {
            onNoShowFailed(resolveNoShowFailureState(err));
          }
        }}
      />

      <CorrectNoShowSheet
        key={`correct-no-show-${generation}`}
        open={sheetState === 'correct-no-show'}
        isSubmitting={isSubmitting}
        contactName={contactName}
        points={correctionPoints}
        services={correctionServices}
        onClose={onClose}
        onSubmit={async (reason) => {
          onSubmittingStart();
          try {
            await correctNoShowMutation.mutateAsync({
              id: bookingId,
              body: { correctedStatus: 'COMPLETED', reason },
            });
            onNoShowCorrected();
          } catch (err) {
            onCorrectFailed(resolveCorrectFailureState(err));
          }
        }}
      />
    </>
  );
}
