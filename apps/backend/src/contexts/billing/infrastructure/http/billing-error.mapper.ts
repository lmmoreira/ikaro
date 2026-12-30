import { HttpException, HttpStatus } from '@nestjs/common';
import { throwProblemDetail } from '@ikaro/nestjs-http';
import {
  BillingErrorCode,
  buildProblemDetail,
  type FeatureInUseProblemDetail,
  GenericErrorCode,
} from '@ikaro/types/protocol/errors';
import { ChargeAlreadyExistsError } from '../../domain/errors/charge-already-exists.error';
import { ChargeConcurrentModificationError } from '../../domain/errors/charge-concurrent-modification.error';
import { IllegalChargeTransitionError } from '../../domain/errors/illegal-charge-transition.error';
import {
  FakeScenarioNotApplicableError,
  ProviderNotSupportedError,
} from '../../domain/errors/billing-provider.errors';
import { RecoveryChargeAlreadyOpenError } from '../../domain/errors/recovery-charge-already-open.error';
import {
  BillingAddressRequiredError,
  BillingIdentityEmailInvalidError,
  BillingIdentityTaxIdInvalidError,
  BillingProviderUnavailableError,
  BillingProvisioningError,
  BillingTenantNotFoundError,
  ChargeNotFoundError,
  ChargeNotPayableError,
  ExemptProtectedError,
  FeatureDependencyUnmetError,
  FeatureHasDependentsError,
  FeatureInUseError,
  FeaturePriceInvariantError,
  GraceNotAllowedError,
  MinorAmountValidationError,
  NoPriceForCountryError,
  PlanAlreadyConfirmedError,
  PlanChangeNotAllowedError,
  PlanEmptyError,
  SignupCountryNotSupportedError,
  SignupTermsNotAcceptedError,
  SimulationNotApplicableError,
  SubscriptionConcurrentModificationError,
  UnsuspendNotAllowedError,
} from '../../domain/errors/billing-domain.error';
import {
  PriceAlreadyExistsError,
  PriceBatchChangedError,
  PriceCurrencyMismatchError,
  PriceCycleNotAvailableError,
  PriceNoticeTooShortError,
  PriceUnchangedError,
} from '../../domain/errors/feature-price-change.errors';
import {
  DiscardNotAllowedError,
  IllegalPurgeJobTransitionError,
  PurgeInProgressError,
  PurgeNotAllowedError,
  PurgeProtectedError,
  SlugConfirmationMismatchError,
} from '../../domain/errors/purge.errors';
import {
  AlreadyCancellingError,
  CancelNotAllowedError,
  ReactivateNotAllowedError,
} from '../../domain/errors/subscription-lifecycle.errors';
import { mapSharedAddressError } from '../../../../shared/http/address-validation-error.mapper';
import { mapSharedVoError } from '../../../../shared/http/vo-validation-error.mapper';

// The refusals of paying a charge (M26-S15, UC-119) that are not a plain conflict: a charge id the
// tenant does not own reads the same as an unknown one (404); the identity a held recovery charge
// waits for is a refusal of the request (422); a provider that cannot issue a link is a retryable
// 503, whose retry the creation job or the manager's next click will satisfy. `ChargeNotPayableError`
// is a 409 and sits with the other conflicts below. Returns when `err` is none of these.
function mapPaymentRefusal(err: unknown): void {
  if (err instanceof ChargeNotFoundError) {
    throw throwProblemDetail(HttpStatus.NOT_FOUND, err.code, err.message);
  }
  if (err instanceof BillingAddressRequiredError) {
    throw throwProblemDetail(HttpStatus.UNPROCESSABLE_ENTITY, err.code, err.message);
  }
  if (err instanceof BillingProviderUnavailableError) {
    throw throwProblemDetail(HttpStatus.SERVICE_UNAVAILABLE, err.code, err.message);
  }
  // No adapter serves the merchant profile key yet (a sandbox or live key before its adapter ships):
  // the same retryable answer. The message names the key, so the client gets a fixed one.
  if (err instanceof ProviderNotSupportedError) {
    throw throwProblemDetail(
      HttpStatus.SERVICE_UNAVAILABLE,
      BillingErrorCode.PROVIDER_UNAVAILABLE,
      'The billing provider is unavailable',
    );
  }
}

// The billing identity save (M26-S16, UC-118): a tax id or an email the billing country refuses is a
// refusal of the request (422); a tenant with no billing account yet (the provisioning window) is a
// retryable 503. The address errors keep the shared mapper's 400. Returns when `err` is none of these.
function mapIdentityRefusal(err: unknown): void {
  if (
    err instanceof BillingIdentityTaxIdInvalidError ||
    err instanceof BillingIdentityEmailInvalidError
  ) {
    throw throwProblemDetail(HttpStatus.UNPROCESSABLE_ENTITY, err.code, err.message);
  }
  if (err instanceof BillingProvisioningError) {
    throw throwProblemDetail(HttpStatus.SERVICE_UNAVAILABLE, err.code, err.message);
  }
}

// Removing BOOKING while a commitment reaches the effective date (UC-136 A11): 409 with the counts
// in `params` (the message interpolates them) and the bounded blocker list beside it, since
// `params` holds scalars only.
function throwFeatureInUse(err: FeatureInUseError): never {
  const { effectiveFrom, bookings, recurringSchedules, blockers } = err.impact;
  const body: FeatureInUseProblemDetail = {
    ...buildProblemDetail(HttpStatus.CONFLICT, err.code, err.message),
    params: { effectiveFrom, bookings, recurringSchedules },
    blockers: [...blockers],
  };
  throw new HttpException(body, HttpStatus.CONFLICT);
}

// The refusals of the plan save and the trial confirm (M26-S19b, UC-136): a plan the state does not
// allow to change (A2, A4, A13), a trial plan already confirmed (A13) and BOOKING still in use (A11),
// all 409. Returns when `err` is none of these.
function mapPlanSaveRefusal(err: unknown): void {
  if (err instanceof FeatureInUseError) throwFeatureInUse(err);
  if (err instanceof PlanChangeNotAllowedError || err instanceof PlanAlreadyConfirmedError) {
    throw throwProblemDetail(HttpStatus.CONFLICT, err.code, err.message);
  }
}

// The refusals of the manager's cancel and reactivate (M26-S20, UC-133 / UC-134): already cancelling,
// nothing to cancel, nothing to reactivate or an operator suspension, all 409. Returns when `err`
// is none of these.
function mapLifecycleRefusal(err: unknown): void {
  if (
    err instanceof AlreadyCancellingError ||
    err instanceof CancelNotAllowedError ||
    err instanceof ReactivateNotAllowedError
  ) {
    throw throwProblemDetail(HttpStatus.CONFLICT, err.code, err.message);
  }
}

// The operator's price changes (M26-S38, UC-112): too little notice, a change that alters nothing, a
// currency or cycle that is not offered (422 each), and a batch that moved or a price that already
// exists (409 each). The notice error also tells the operator the minimum, in `params`. Returns when
// `err` is none of these.
function mapPriceChangeRefusal(err: unknown): void {
  if (err instanceof PriceNoticeTooShortError) {
    throw new HttpException(
      {
        ...buildProblemDetail(HttpStatus.UNPROCESSABLE_ENTITY, err.code, err.message),
        params: { minNoticeDays: err.minNoticeDays },
      },
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  if (
    err instanceof PriceUnchangedError ||
    err instanceof PriceCurrencyMismatchError ||
    err instanceof PriceCycleNotAvailableError
  ) {
    throw throwProblemDetail(HttpStatus.UNPROCESSABLE_ENTITY, err.code, err.message);
  }
  if (err instanceof PriceBatchChangedError || err instanceof PriceAlreadyExistsError) {
    throw throwProblemDetail(HttpStatus.CONFLICT, err.code, err.message);
  }
  // A price shape or amount the aggregate refuses (a tier the feature is not sold in, an amount
  // that is not a positive integer of minor units): the request is wrong, never a server fault.
  if (err instanceof FeaturePriceInvariantError) {
    throw throwProblemDetail(HttpStatus.BAD_REQUEST, GenericErrorCode.VALUE_INVALID, err.message);
  }
  if (err instanceof MinorAmountValidationError) {
    throw throwProblemDetail(
      HttpStatus.BAD_REQUEST,
      GenericErrorCode.VALUE_OUT_OF_RANGE,
      err.message,
    );
  }
}

// The refusals of the tenant purge (M27, UC-147 / UC-141): a purge already requested and a state
// that does not allow it are 409; Ikaro's own tenant is protected, 403. Returns when `err` is none of these.
function mapPurgeRefusal(err: unknown): void {
  if (err instanceof PurgeProtectedError) {
    throw throwProblemDetail(HttpStatus.FORBIDDEN, err.code, err.message);
  }
  if (err instanceof SlugConfirmationMismatchError) {
    throw throwProblemDetail(HttpStatus.BAD_REQUEST, err.code, err.message);
  }
  // A suspension that is merely too young also tells the operator when the tenant becomes eligible.
  if (err instanceof PurgeNotAllowedError && err.availableAt !== null) {
    throw new HttpException(
      {
        ...buildProblemDetail(HttpStatus.CONFLICT, err.code, err.message),
        params: { availableAt: err.availableAt.toISOString() },
      },
      HttpStatus.CONFLICT,
    );
  }
  if (
    err instanceof PurgeInProgressError ||
    err instanceof PurgeNotAllowedError ||
    err instanceof DiscardNotAllowedError
  ) {
    throw throwProblemDetail(HttpStatus.CONFLICT, err.code, err.message);
  }
}

// The operator-side refusals (M25-S15b, UC-111 / UC-137, and the tenant purge, M27): the exempt
// protection is a 403, so are the purge refusals' protected tenant; the state conflicts are 409s
// (mapped below and in `mapPurgeRefusal`). Returns when `err` is none of these.
function mapOperatorRefusal(err: unknown): void {
  if (err instanceof ExemptProtectedError) {
    throw throwProblemDetail(HttpStatus.FORBIDDEN, err.code, err.message);
  }
  mapPurgeRefusal(err);
}

// The refusals of the manager's billing page: paying a charge, saving a plan, cancelling and reactivating.
function mapManagerRefusal(err: unknown): void {
  mapPaymentRefusal(err);
  mapPlanSaveRefusal(err);
  mapLifecycleRefusal(err);
}

// Billing's domain-error-to-HTTP mapper (M25-S06). Today it only handles the shared VO errors the
// Billing aggregates construct (CountryCode, CalendarDate, TaxId, ...). Billing's own domain errors
// are added by the story that first gives them an HTTP surface (S15b mapped the operator refusals,
// S16 the identity save); until then the unmapped ones stay on the error-mapper-coverage
// exceptions in architecture-policy.json.
export function mapBillingError(err: unknown): never {
  mapSharedAddressError(err);
  mapSharedVoError(err);
  mapIdentityRefusal(err);
  mapPriceChangeRefusal(err);
  // SIGNUP_TERMS_NOT_ACCEPTED: a business refusal, 422 per docs/API_CONTRACTS.md (M25-S09).
  // SIGNUP_COUNTRY_NOT_SUPPORTED (M26-S24, UC-127 A7): the same kind of refusal, 422.
  if (err instanceof SignupTermsNotAcceptedError || err instanceof SignupCountryNotSupportedError) {
    throw throwProblemDetail(HttpStatus.UNPROCESSABLE_ENTITY, err.code, err.message);
  }
  // A proposed plan selection that is not valid (UC-136 A1, A5, A6): the request is well formed but
  // the plan rules refuse it, 422 each.
  if (
    err instanceof FeatureDependencyUnmetError ||
    err instanceof FeatureHasDependentsError ||
    err instanceof PlanEmptyError ||
    err instanceof NoPriceForCountryError
  ) {
    throw throwProblemDetail(HttpStatus.UNPROCESSABLE_ENTITY, err.code, err.message);
  }
  // An unknown tenant id on the access lookup: 404 with Platform's TENANT_NOT_FOUND (M25-S13).
  if (err instanceof BillingTenantNotFoundError) {
    throw throwProblemDetail(HttpStatus.NOT_FOUND, err.code, err.message);
  }
  mapManagerRefusal(err);
  mapOperatorRefusal(err);
  // The optimistic version check lost a race behind B-R1 (or a writer that skipped it): the client
  // reloads and retries, like the other contexts' CONCURRENT_MODIFICATION codes.
  if (
    err instanceof GraceNotAllowedError ||
    err instanceof UnsuspendNotAllowedError ||
    // A charge that was cancelled, refunded or charged back cannot be paid any more (UC-119 A5).
    err instanceof ChargeNotPayableError ||
    err instanceof SubscriptionConcurrentModificationError ||
    // The Charge errors (M26-S02) are internal: the two "already" ones are consumed by the use
    // cases, and none has a client code of its own, so they answer the same generic conflict.
    err instanceof IllegalChargeTransitionError ||
    err instanceof IllegalPurgeJobTransitionError ||
    err instanceof ChargeConcurrentModificationError ||
    err instanceof ChargeAlreadyExistsError ||
    err instanceof RecoveryChargeAlreadyOpenError ||
    // Dev `simulate`: the event does not apply, so nothing was delivered.
    err instanceof SimulationNotApplicableError ||
    err instanceof FakeScenarioNotApplicableError
  ) {
    throw throwProblemDetail(HttpStatus.CONFLICT, err.code, err.message);
  }
  if (err instanceof Error) throw err;
  throw new Error(`Unexpected error: ${String(err)}`);
}
