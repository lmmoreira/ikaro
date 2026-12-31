import { HttpException, HttpStatus } from '@nestjs/common';
import { throwProblemDetail } from '@ikaro/nestjs-http';
import { mapSharedAddressError } from '../../../../shared/http/address-validation-error.mapper';
import { mapSharedVoError } from '../../../../shared/http/vo-validation-error.mapper';
import { ProblemDetail } from '@ikaro/types/protocol/errors';
import { mapRecurringScheduleProblem } from './recurring-schedule-problem.mapper';
import { mapServicePolicyProblem } from './service-policy-problem.mapper';
import { SPLIT_ERROR_GROUPS } from './split-error-groups';
import {
  AvailabilityDateInPastError,
  AvailabilityRangeInvalidError,
  BookingAddressValidationError,
  BookingAlreadyTerminalError,
  BookingApprovalHoldExpiredError,
  BookingBundlePartiallyUnavailableError,
  BookingCustomerNotFoundError,
  BookingConcurrentModificationError,
  BookingDiscountDisabledError,
  BookingDiscountExceedsTotalError,
  BookingDiscountMismatchError,
  BookingDiscountNotAvailableError,
  BookingDomainError,
  BookingDurationOutOfRangeError,
  BookingForbiddenError,
  BookingInfoMessageTooShortError,
  BookingIntakeAnswerMissingError,
  BookingInvalidMultipleVariableServicesError,
  BookingLegUnavailableError,
  BookingNotFoundError,
  BookingPhotoNotOnBookingError,
  BookingNotYetEndedError,
  BookingRejectionReasonTooShortError,
  BookingResourceRequirementUnknownError,
  BookingResourceSelectionRequiredError,
  BookingScheduledInPastError,
  BookingTooFarAheadError,
  BookingTooSoonError,
  BookingServiceBookingConfigModelMismatchError,
  BookingServiceBookingModelImmutableError,
  BookingServiceBookingModelMismatchError,
  BookingServiceConcurrentModificationError,
  BookingServiceHasLegsError,
  BookingServiceLegsCustomDurationConflictError,
  BookingServiceLegsTooFewError,
  BookingServiceResourceTypeUnavailableError,
  BookingServiceSessionNotBookableError,
  BookingSlotUnavailableError,
  CancellationWindowExpiredError,
  ClassResourceSlotBookingModelMismatchError,
  ClassResourceSlotDuplicateTypeError,
  ClassResourceSlotEmptyPoolError,
  ClassResourceSlotResourceNotActiveError,
  ClosureDateInPastError,
  CompleteBookingLinesIncompleteError,
  CustomerPhoneNotSetError,
  DayAlreadyOpenInSettingsError,
  InvalidBookingTransitionError,
  OpeningDateInPastError,
  OpeningExceedsTenantWindowError,
  TenantOpeningRequiredError,
  TenantOpeningHasResourceDependentsError,
  ResourceAlreadyActiveError,
  ResourceNoWorkingHoursError,
  ResourceLocationCannotBeDeactivatedError,
  ResourceLocationTypeImmutableError,
  ResourceLocationWorkingHoursImmutableError,
  ResourceNotActiveError,
  ResourceNotFoundError,
  ResourceRequirementInvalidError,
  ResourceRequirementSetInvalidError,
  ResourceStaffAlreadyWrappedError,
  ResourceStaffNotFoundError,
  ResourceTypeNotCreatableError,
  ResourceWorkingHoursOutsideTenantHoursError,
  RescheduleWindowExpiredError,
  ScheduleAlreadyClosedError,
  ScheduleClosureNotFoundError,
  ScheduleOpeningAlreadyExistsError,
  ScheduleOpeningNotFoundError,
  ServiceBookingPolicyInvalidError,
  ServicePublicSlugTakenError,
  ServiceDeactivatedError,
  ServiceDurationPolicyRequiresPricingError,
  ServiceLegInvalidError,
  ServiceNotFoundError,
  RecurringBookingScheduleNotFoundError,
  RecurringBookingScheduleConflictError,
  RecurringBookingScheduleCapReachedError,
  RecurringBookingScheduleNotActiveError,
  RecurringBookingScheduleNotPendingApprovalError,
  RecurringBookingScheduleForbiddenError,
  ResourceScopedScheduleRemovalForbiddenError,
  FutureCommitmentExceptionNotFoundError,
  FutureCommitmentExceptionAlreadyResolvedError,
  FutureCommitmentExceptionReassignTargetInvalidError,
} from '../../domain/errors/booking-domain.error';

type BookingDomainErrorCtor = new (...args: never[]) => BookingDomainError;

// Groups of error classes mapped to the same HTTP status — order matters, first match wins
// (mirrors the original if-chain's order). Kept as a data table rather than a long if-chain so
// mapBookingError() itself stays under docs/CODE_STANDARDS.md's function-length limit.
const STATUS_BY_ERROR_GROUP: [BookingDomainErrorCtor[], HttpStatus][] = [
  ...SPLIT_ERROR_GROUPS,
  [
    [
      BookingForbiddenError,
      RecurringBookingScheduleForbiddenError,
      ResourceScopedScheduleRemovalForbiddenError,
    ],
    HttpStatus.FORBIDDEN,
  ],
  [
    [
      BookingInfoMessageTooShortError,
      BookingRejectionReasonTooShortError,
      CompleteBookingLinesIncompleteError,
      BookingPhotoNotOnBookingError,
    ],
    HttpStatus.BAD_REQUEST,
  ],
  [[CustomerPhoneNotSetError], HttpStatus.UNPROCESSABLE_ENTITY],
  [
    [
      ServiceNotFoundError,
      ScheduleClosureNotFoundError,
      ScheduleOpeningNotFoundError,
      BookingNotFoundError,
      BookingCustomerNotFoundError,
      ResourceNotFoundError,
      ResourceStaffNotFoundError,
      RecurringBookingScheduleNotFoundError,
      FutureCommitmentExceptionNotFoundError,
    ],
    HttpStatus.NOT_FOUND,
  ],
  [
    [
      ServiceDeactivatedError,
      ScheduleAlreadyClosedError,
      ScheduleOpeningAlreadyExistsError,
      BookingSlotUnavailableError,
      BookingBundlePartiallyUnavailableError,
      BookingLegUnavailableError,
      BookingConcurrentModificationError,
      ResourceStaffAlreadyWrappedError,
      ResourceNotActiveError,
      ResourceAlreadyActiveError,
      ResourceLocationCannotBeDeactivatedError,
      ResourceLocationTypeImmutableError,
      ResourceLocationWorkingHoursImmutableError,
      TenantOpeningHasResourceDependentsError,
      BookingServiceHasLegsError,
      BookingServiceLegsCustomDurationConflictError,
      BookingServiceBookingModelImmutableError,
      BookingServiceBookingModelMismatchError,
      BookingServiceConcurrentModificationError,
      ServicePublicSlugTakenError,
      BookingServiceSessionNotBookableError,
      BookingServiceBookingConfigModelMismatchError,
      RecurringBookingScheduleConflictError,
      RecurringBookingScheduleCapReachedError,
      RecurringBookingScheduleNotActiveError,
      RecurringBookingScheduleNotPendingApprovalError,
      FutureCommitmentExceptionAlreadyResolvedError,
      FutureCommitmentExceptionReassignTargetInvalidError,
      BookingAlreadyTerminalError,
      BookingApprovalHoldExpiredError,
    ],
    HttpStatus.CONFLICT,
  ],
  [
    [
      BookingDiscountNotAvailableError,
      BookingDiscountDisabledError,
      BookingDiscountMismatchError,
      BookingDiscountExceedsTotalError,
    ],
    HttpStatus.UNPROCESSABLE_ENTITY,
  ],
  [
    [
      CancellationWindowExpiredError,
      RescheduleWindowExpiredError,
      BookingScheduledInPastError,
      BookingTooSoonError,
      BookingTooFarAheadError,
      BookingNotYetEndedError,
    ],
    HttpStatus.UNPROCESSABLE_ENTITY,
  ],
  [[InvalidBookingTransitionError], HttpStatus.UNPROCESSABLE_ENTITY],
  [
    [
      ClosureDateInPastError,
      OpeningDateInPastError,
      DayAlreadyOpenInSettingsError,
      OpeningExceedsTenantWindowError,
      TenantOpeningRequiredError,
      AvailabilityDateInPastError,
      AvailabilityRangeInvalidError,
    ],
    HttpStatus.UNPROCESSABLE_ENTITY,
  ],
  [
    [
      ResourceNoWorkingHoursError,
      ResourceWorkingHoursOutsideTenantHoursError,
      ResourceTypeNotCreatableError,
    ],
    HttpStatus.UNPROCESSABLE_ENTITY,
  ],
  [
    [
      BookingServiceLegsTooFewError,
      BookingServiceResourceTypeUnavailableError,
      BookingResourceSelectionRequiredError,
      BookingResourceRequirementUnknownError,
      ResourceRequirementInvalidError,
      ResourceRequirementSetInvalidError,
      ServiceLegInvalidError,
      ClassResourceSlotDuplicateTypeError,
      ClassResourceSlotEmptyPoolError,
      ClassResourceSlotResourceNotActiveError,
      ClassResourceSlotBookingModelMismatchError,
      ServiceDurationPolicyRequiresPricingError,
      ServiceBookingPolicyInvalidError,
    ],
    HttpStatus.UNPROCESSABLE_ENTITY,
  ],
  [
    [
      BookingDurationOutOfRangeError,
      BookingIntakeAnswerMissingError,
      BookingInvalidMultipleVariableServicesError,
    ],
    HttpStatus.UNPROCESSABLE_ENTITY,
  ],
];

function throwAddressValidationProblem(err: BookingAddressValidationError): never {
  const body: ProblemDetail = {
    type: 'about:blank',
    title: 'Bad Request',
    status: HttpStatus.BAD_REQUEST,
    code: err.code,
    field: err.field,
    params: err.params,
    detail: err.message,
  };
  throw new HttpException(body, HttpStatus.BAD_REQUEST);
}

export function mapBookingError(err: unknown): never {
  if (err instanceof BookingAddressValidationError) throwAddressValidationProblem(err);
  mapRecurringScheduleProblem(err);
  mapServicePolicyProblem(err);
  mapSharedAddressError(err);
  mapSharedVoError(err);

  if (err instanceof BookingDomainError) {
    for (const [errorClasses, status] of STATUS_BY_ERROR_GROUP) {
      if (errorClasses.some((ErrorClass) => err instanceof ErrorClass)) {
        throw throwProblemDetail(status, err.code, err.message, err.field);
      }
    }
    throw throwProblemDetail(HttpStatus.BAD_REQUEST, err.code, err.message, err.field);
  }

  if (err instanceof Error) throw err;
  throw new Error(`Unexpected error: ${String(err)}`);
}
