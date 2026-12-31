import { HttpException, HttpStatus } from '@nestjs/common';
import {
  AddressErrorCode,
  BookingErrorCode,
  CountryCodeErrorCode,
  EmailErrorCode,
  MoneyErrorCode,
  PhoneErrorCode,
  TimeOfDayErrorCode,
} from '@ikaro/types';
import { AddressValidationError } from '../../../../shared/value-objects/address';
import { CountryCodeValidationError } from '../../../../shared/value-objects/country-code.vo';
import { MoneyValidationError } from '../../../../shared/value-objects/money';
import { PhoneNumberValidationError } from '../../../../shared/value-objects/phone-number.vo';
import { TimeOfDayValidationError } from '../../../../shared/value-objects/time-of-day.vo';
import { EmailValidationError } from '../../../../shared/value-objects/email.vo';
import {
  BookingAddressValidationError,
  BookingConcurrentModificationError,
  BookingDiscountDisabledError,
  BookingDiscountExceedsTotalError,
  BookingDiscountMismatchError,
  BookingDiscountNotAvailableError,
  BookingDomainError,
  BookingForbiddenError,
  BookingNotFoundError,
  BookingPhotoNotOnBookingError,
  BookingPhotoNotUploadedError,
  BookingRejectionReasonTooShortError,
  BookingResourceRequirementUnknownError,
  BookingServiceBookingModelImmutableError,
  BookingServiceBookingModelMismatchError,
  BookingServiceConcurrentModificationError,
  BookingServiceHasLegsError,
  BookingServiceLegsCustomDurationConflictError,
  BookingServiceLegsTooFewError,
  BookingServiceResourceTypeUnavailableError,
  BookingServiceSessionNotBookableError,
  BookingOutsideBusinessHoursError,
  BookingSlotClosedError,
  BookingSlotUnavailableError,
  BookingTooFarAheadError,
  BookingTooSoonError,
  ClassResourceSlotBookingModelMismatchError,
  ClassResourceSlotDuplicateTypeError,
  ClassResourceSlotEmptyPoolError,
  ClassResourceSlotResourceNotActiveError,
  ClosureDateInPastError,
  InvalidBookingTransitionError,
  ResourceNotActiveError,
  ResourceRequirementInvalidError,
  ResourceRequirementSetInvalidError,
  ScheduleAlreadyClosedError,
  ScheduleClosureNotFoundError,
  ServiceBookingPolicyInvalidError,
  ServiceDeactivatedError,
  ServiceLegInvalidError,
  ServiceNotFoundError,
  RecurringBookingScheduleNotFoundError,
  RecurringBookingScheduleConflictError,
  RecurringBookingScheduleCapReachedError,
  RecurringBookingScheduleNotActiveError,
  RecurringBookingScheduleNotPendingApprovalError,
  RecurringBookingScheduleIneligibleServiceError,
  FutureCommitmentExceptionNotFoundError,
  FutureCommitmentExceptionAlreadyResolvedError,
  FutureCommitmentExceptionReassignTargetInvalidError,
  RecurringBookingScheduleForbiddenError,
  RecurringBookingScheduleInvalidDateRangeError,
  RecurringBookingScheduleNoOccurrencesError,
  RecurringBookingScheduleTermExceededError,
  ResourceScopedScheduleRemovalForbiddenError,
} from '../../domain/errors/booking-domain.error';
import { mapBookingError } from './booking-error.mapper';

function call(err: unknown): HttpException {
  try {
    mapBookingError(err);
    throw new Error('mapBookingError should have thrown');
  } catch (e) {
    return e as HttpException;
  }
}

describe('mapBookingError', () => {
  it('maps BookingAddressValidationError to 400 with code and field', () => {
    const err = call(
      new BookingAddressValidationError(
        'Invalid CEP: 123',
        AddressErrorCode.POSTAL_CODE_INVALID,
        'pickupAddress',
      ),
    );
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({
      code: AddressErrorCode.POSTAL_CODE_INVALID,
      field: 'pickupAddress',
    });
  });

  it('maps BookingAddressValidationError to 400 with params when present', () => {
    const err = call(
      new BookingAddressValidationError(
        'street is required',
        AddressErrorCode.FIELD_REQUIRED,
        'pickupAddress',
        { field: 'street' },
      ),
    );
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({
      code: AddressErrorCode.FIELD_REQUIRED,
      field: 'pickupAddress',
      params: { field: 'street' },
    });
  });

  it('maps raw AddressValidationError to 400 with code, no field (defensive fallback)', () => {
    const err = call(
      new AddressValidationError('Invalid CEP: 123', AddressErrorCode.POSTAL_CODE_INVALID),
    );
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({ code: AddressErrorCode.POSTAL_CODE_INVALID });
    expect((err.getResponse() as { field?: string }).field).toBeUndefined();
  });

  it('maps CountryCodeValidationError to 400 with code', () => {
    const err = call(
      new CountryCodeValidationError(
        'countryCode must be supported',
        CountryCodeErrorCode.UNSUPPORTED,
      ),
    );
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({ code: CountryCodeErrorCode.UNSUPPORTED });
  });

  it('maps ServiceNotFoundError to 404 with code', () => {
    const err = call(new ServiceNotFoundError('svc-id'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(err.getResponse()).toMatchObject({ code: BookingErrorCode.SERVICE_NOT_FOUND });
  });

  it('maps ScheduleClosureNotFoundError to 404', () => {
    const err = call(new ScheduleClosureNotFoundError('cls-id'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.NOT_FOUND);
  });

  it('maps BookingNotFoundError to 404', () => {
    const err = call(new BookingNotFoundError('bk-id'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.NOT_FOUND);
  });

  it('maps BookingForbiddenError to 403', () => {
    const err = call(new BookingForbiddenError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.FORBIDDEN);
  });

  it('maps ResourceScopedScheduleRemovalForbiddenError to 403 with BOOKING_FORBIDDEN', () => {
    const err = call(new ResourceScopedScheduleRemovalForbiddenError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(err.getResponse()).toMatchObject({ code: BookingErrorCode.FORBIDDEN });
  });

  it('maps ServiceDeactivatedError to 409', () => {
    const err = call(new ServiceDeactivatedError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps ResourceNotActiveError to 409', () => {
    const err = call(new ResourceNotActiveError('resource-1'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps BookingServiceHasLegsError to 409', () => {
    const err = call(new BookingServiceHasLegsError('service-1'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps BookingServiceLegsCustomDurationConflictError to 409', () => {
    const err = call(new BookingServiceLegsCustomDurationConflictError('service-1'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps BookingServiceBookingModelImmutableError to 409', () => {
    const err = call(new BookingServiceBookingModelImmutableError('service-1'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps BookingServiceBookingModelMismatchError to 409', () => {
    const err = call(new BookingServiceBookingModelMismatchError('service-1'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps BookingServiceSessionNotBookableError to 409', () => {
    const err = call(new BookingServiceSessionNotBookableError('service-1'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps BookingServiceConcurrentModificationError to 409', () => {
    const err = call(new BookingServiceConcurrentModificationError('service-1'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps BookingTooSoonError to 422', () => {
    const err = call(new BookingTooSoonError(24));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps BookingTooFarAheadError to 422', () => {
    const err = call(new BookingTooFarAheadError(90));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps BookingServiceLegsTooFewError to 422', () => {
    const err = call(new BookingServiceLegsTooFewError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps BookingServiceResourceTypeUnavailableError to 422', () => {
    const err = call(new BookingServiceResourceTypeUnavailableError('EQUIPMENT'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps BookingResourceRequirementUnknownError to 422 with its own code', () => {
    const err = call(new BookingResourceRequirementUnknownError());
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(JSON.stringify(err.getResponse())).toContain(
      BookingErrorCode.RESOURCE_REQUIREMENT_UNKNOWN,
    );
  });

  it('maps ResourceRequirementInvalidError to 422', () => {
    const err = call(new ResourceRequirementInvalidError('quantity-must-be-positive'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps ResourceRequirementSetInvalidError to 422 with its own code and field (TD72)', () => {
    const err = call(
      new ResourceRequirementSetInvalidError('label-required', 'resourceRequirements.1.label'),
    );
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(err.getResponse()).toMatchObject({
      code: 'BOOKING_SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED',
      field: 'resourceRequirements.1.label',
    });
  });

  it('maps ServiceLegInvalidError to 422', () => {
    const err = call(new ServiceLegInvalidError('duration-must-be-positive'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps ClassResourceSlotDuplicateTypeError to 422', () => {
    const err = call(new ClassResourceSlotDuplicateTypeError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps ClassResourceSlotResourceNotActiveError to 422', () => {
    const err = call(new ClassResourceSlotResourceNotActiveError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps ClassResourceSlotEmptyPoolError to 422', () => {
    const err = call(new ClassResourceSlotEmptyPoolError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps ClassResourceSlotBookingModelMismatchError to 422', () => {
    const err = call(new ClassResourceSlotBookingModelMismatchError('required-for-session'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps ScheduleAlreadyClosedError to 409', () => {
    const err = call(new ScheduleAlreadyClosedError('2026-12-25'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps BookingSlotUnavailableError to 409', () => {
    const err = call(new BookingSlotUnavailableError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it.each([
    ['BookingSlotClosedError', new BookingSlotClosedError(), BookingErrorCode.SLOT_CLOSED],
    [
      'BookingOutsideBusinessHoursError',
      new BookingOutsideBusinessHoursError(),
      BookingErrorCode.OUTSIDE_BUSINESS_HOURS,
    ],
  ])('maps %s to 409 with its own code', (_label, error, code) => {
    const err = call(error);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(err.getResponse()).toMatchObject({ code });
  });

  it('maps BookingConcurrentModificationError to 409', () => {
    const err = call(new BookingConcurrentModificationError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(err.getResponse()).toMatchObject({
      code: BookingErrorCode.CONCURRENT_MODIFICATION,
    });
  });

  it('maps InvalidBookingTransitionError to 422', () => {
    const err = call(new InvalidBookingTransitionError('COMPLETED', 'APPROVED'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps ClosureDateInPastError to 422', () => {
    const err = call(new ClosureDateInPastError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps BookingRejectionReasonTooShortError to 400 with code and field', () => {
    const err = call(new BookingRejectionReasonTooShortError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({
      code: BookingErrorCode.REJECTION_REASON_TOO_SHORT,
      field: 'reason',
    });
  });

  it('maps BookingPhotoNotUploadedError to 400', () => {
    const err = call(new BookingPhotoNotUploadedError('tenants/t1/bookings/b1/photo.jpg'));
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
  });

  it('maps BookingPhotoNotOnBookingError to 400 with its code', () => {
    const err = call(new BookingPhotoNotOnBookingError('tenants/t1/bookings/b1/photo.jpg', 'b1'));
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({ code: BookingErrorCode.PHOTO_NOT_ON_BOOKING });
  });

  it('maps BookingDiscountNotAvailableError to 422', () => {
    const err = call(new BookingDiscountNotAvailableError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps BookingDiscountDisabledError to 422', () => {
    const err = call(new BookingDiscountDisabledError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps BookingDiscountMismatchError to 422', () => {
    const err = call(new BookingDiscountMismatchError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps BookingDiscountExceedsTotalError to 422', () => {
    const err = call(new BookingDiscountExceedsTotalError());
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps generic BookingDomainError to 400, preserving the code carried on the instance', () => {
    const err = call(
      new BookingDomainError('tenantId is required', BookingErrorCode.TENANT_ID_REQUIRED),
    );
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({ code: BookingErrorCode.TENANT_ID_REQUIRED });
  });

  it('maps MoneyValidationError to 400 with code', () => {
    const err = call(
      new MoneyValidationError('Invalid money amount: NaN', MoneyErrorCode.AMOUNT_INVALID),
    );
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({ code: MoneyErrorCode.AMOUNT_INVALID });
  });

  it('maps PhoneNumberValidationError to 400 with code', () => {
    const err = call(
      new PhoneNumberValidationError('"123" is not valid', PhoneErrorCode.FORMAT_INVALID),
    );
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({ code: PhoneErrorCode.FORMAT_INVALID });
  });

  it('maps EmailValidationError to 400 with code', () => {
    const err = call(new EmailValidationError('bad email', EmailErrorCode.FORMAT_INVALID));
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({ code: EmailErrorCode.FORMAT_INVALID });
  });

  it('maps TimeOfDayValidationError to 400 with code', () => {
    const err = call(new TimeOfDayValidationError('bad time', TimeOfDayErrorCode.FORMAT_INVALID));
    expect(err.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(err.getResponse()).toMatchObject({ code: TimeOfDayErrorCode.FORMAT_INVALID });
  });

  it('maps RecurringBookingScheduleNotFoundError to 404', () => {
    const err = call(new RecurringBookingScheduleNotFoundError('sched-id'));
    expect(err.getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(err.getResponse()).toMatchObject({
      code: BookingErrorCode.RECURRING_SCHEDULE_NOT_FOUND,
    });
  });

  it('maps RecurringBookingScheduleConflictError to 409', () => {
    const err = call(new RecurringBookingScheduleConflictError([]));
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps RecurringBookingScheduleCapReachedError to 409', () => {
    const err = call(new RecurringBookingScheduleCapReachedError('resource'));
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps RecurringBookingScheduleNotPendingApprovalError to 409', () => {
    const err = call(new RecurringBookingScheduleNotPendingApprovalError('sched-id'));
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(err.getResponse()).toMatchObject({
      code: 'BOOKING_RECURRING_SCHEDULE_NOT_PENDING_APPROVAL',
    });
  });

  it('maps RecurringBookingScheduleNotActiveError to 409', () => {
    const err = call(new RecurringBookingScheduleNotActiveError('sched-id'));
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it('maps RecurringBookingScheduleIneligibleServiceError to 422', () => {
    const err = call(new RecurringBookingScheduleIneligibleServiceError('not-appointment'));
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('maps FutureCommitmentExceptionNotFoundError to 404', () => {
    const err = call(new FutureCommitmentExceptionNotFoundError('exception-1'));
    expect(err.getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(err.getResponse()).toMatchObject({ code: BookingErrorCode.EXCEPTION_NOT_FOUND });
  });

  it('maps FutureCommitmentExceptionAlreadyResolvedError to 409', () => {
    const err = call(new FutureCommitmentExceptionAlreadyResolvedError('exception-1'));
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(err.getResponse()).toMatchObject({ code: BookingErrorCode.EXCEPTION_ALREADY_RESOLVED });
  });

  it('maps FutureCommitmentExceptionReassignTargetInvalidError to 409', () => {
    const err = call(
      new FutureCommitmentExceptionReassignTargetInvalidError('the resource is busy'),
    );
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(err.getResponse()).toMatchObject({
      code: BookingErrorCode.EXCEPTION_REASSIGN_TARGET_INVALID,
    });
  });

  it('maps RecurringBookingScheduleForbiddenError to 403', () => {
    const err = call(new RecurringBookingScheduleForbiddenError());
    expect(err.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(err.getResponse()).toMatchObject({
      code: BookingErrorCode.RECURRING_SCHEDULE_FORBIDDEN,
    });
  });

  it('maps RecurringBookingScheduleInvalidDateRangeError to 422', () => {
    const err = call(new RecurringBookingScheduleInvalidDateRangeError());
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(err.getResponse()).toMatchObject({
      code: BookingErrorCode.RECURRING_SCHEDULE_INVALID_DATE_RANGE,
    });
  });

  it('maps RecurringBookingScheduleNoOccurrencesError to 422', () => {
    const err = call(new RecurringBookingScheduleNoOccurrencesError());
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(err.getResponse()).toMatchObject({
      code: BookingErrorCode.RECURRING_SCHEDULE_NO_OCCURRENCES,
    });
  });

  it('maps ServiceBookingPolicyInvalidError to 422 with its own code and the limit in params', () => {
    const err = call(
      new ServiceBookingPolicyInvalidError('max-advance-exceeds-tenant', { maxAdvanceDays: 90 }),
    );
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(err.getResponse()).toMatchObject({
      status: 422,
      code: BookingErrorCode.SERVICE_POLICY_MAX_ADVANCE_EXCEEDS_TENANT,
      field: 'maxBookingAdvanceDaysOverride',
      params: { maxAdvanceDays: 90 },
    });
  });

  it('maps a ServiceBookingPolicyInvalidError without a limit to 422 with no params', () => {
    const err = call(new ServiceBookingPolicyInvalidError('custom-duration-details-required'));
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    const body = err.getResponse() as Record<string, unknown>;
    expect(body).toMatchObject({
      code: BookingErrorCode.SERVICE_POLICY_DURATION_DETAILS_REQUIRED,
      field: 'durationMinMinutes',
    });
    expect(body).not.toHaveProperty('params');
  });

  it('maps RecurringBookingScheduleTermExceededError to 422 with the limit in params', () => {
    const err = call(new RecurringBookingScheduleTermExceededError(90, '2026-11-30'));
    expect(err.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(err.getResponse()).toMatchObject({
      status: 422,
      code: BookingErrorCode.RECURRING_SCHEDULE_TERM_EXCEEDED,
      field: 'endsOn',
      params: { maxTermDays: 90, latestEndsOn: '2026-11-30' },
    });
  });

  it('maps a RecurringBookingScheduleConflictError with occurrences to 409 carrying conflicts', () => {
    const err = call(
      new RecurringBookingScheduleConflictError([
        { occurrenceStart: new Date('2026-09-08T13:00:00.000Z'), reason: 'CLOSED' },
        { occurrenceStart: new Date('2026-09-22T13:00:00.000Z'), reason: 'OCCUPIED' },
      ]),
    );
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(err.getResponse()).toMatchObject({
      status: 409,
      code: BookingErrorCode.RECURRING_SCHEDULE_CONFLICT,
      conflicts: [
        { occurrenceStart: '2026-09-08T13:00:00.000Z', reason: 'CLOSED' },
        { occurrenceStart: '2026-09-22T13:00:00.000Z', reason: 'OCCUPIED' },
      ],
    });
  });

  it('omits conflicts from a RecurringBookingScheduleConflictError with no occurrences', () => {
    const err = call(new RecurringBookingScheduleConflictError([]));
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(err.getResponse()).not.toHaveProperty('conflicts');
  });

  it('rethrows plain Error unchanged', () => {
    const original = new Error('unexpected');
    expect(() => mapBookingError(original)).toThrow(original);
  });

  it('wraps unknown non-Error values in Error', () => {
    expect(() => mapBookingError('string error')).toThrow(Error);
  });
});
